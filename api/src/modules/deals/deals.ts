import { and, count, eq, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { deals } from '#/db/schema/deals.ts';
import { PROBABILITIES, pipelines, stages } from '#/db/schema/pipelines.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { labelsInPipeline } from '#/modules/labels/labels.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { assertStageAllows, visibleDeals } from '#/modules/pipelines/visibility.ts';
import { CursorPage, found, Id, Removed } from '#/modules/shared.ts';
import { queueRestate } from '#/modules/loyalty/scores/jobs.ts';
import { payingPoints, payPointsFirst } from '#/modules/loyalty/scores/paying.ts';
import { removeDealVouchers } from '#/modules/loyalty/vouchers/dealSettle.ts';
import { archiveProcedures } from './archive.ts';
import { assertContacts } from './catalog.ts';
import { fromConversation } from './conversation.ts';
import { createDeal } from './create.ts';
import { publishChanges } from './activity.ts';
import { assertLineAssignees, dealColumns, dealFor } from './deals.service.ts';
import { followLines } from './follow-lines.ts';
import { linesOf, lockDeal, refreshTotals } from './lines.service.ts';
import { assertPayments, typedPayments } from './payments.ts';
import { ratesToTake } from './rates.ts';
import { DealRate, keepRates, ratesOf } from './rates.service.ts';
import { dealConditions, listDeals } from './list.ts';
import { copyDeal, moveDeal } from './move.ts';
import { propertyProcedures } from './properties.ts';
import { CreateDeal, Deal, DealFilters, DealLine, MoveDeal, UpdateDeal } from './schemas.ts';
import { stageHistoryProcedures } from './stage-history.ts';
import { timelineProcedures } from './timeline.ts';
import { transferProcedures } from './transfer.ts';

const one = found('deal');
const view = permission('deal.view');
const manage = permission('deal.manage');

const list = reads(view)
  .route({
    summary: 'List deals, filtered and paged: board order within a stage, else newest first',
  })
  .input(
    DealFilters.extend({
      cursor: Id.optional(),
      limit: z.int().min(1).max(100).default(30),
    }),
  )
  .output(
    CursorPage(
      // Where the deal stands, for lists that cross pipelines (a customer's deals).
      Deal.extend({ pipelineId: z.string(), stageName: z.string(), pipelineName: z.string() }),
    ),
  )
  .handler(({ input: { cursor, limit, ...filters }, context: { tx, member } }) =>
    listDeals(tx, member, filters, { cursor, limit }),
  );

/** Count and amount by currency of the deals the filters match. */
const totals = reads(view)
  .route({
    summary: 'Count and total the deals the filters match, per currency, in its smallest unit',
  })
  .input(DealFilters)
  .output(
    z.array(
      z.object({
        currency: z.string(),
        deals: z.number(),
        amount: z.number(),
        unusedAmount: z.number(),
      }),
    ),
  )
  .handler(({ input, context: { tx, member } }) =>
    tx
      .select({
        currency: deals.currency,
        deals: count(deals.id),
        amount: sum(deals.totalAmount).mapWith(Number),
        unusedAmount: sum(deals.unusedAmount).mapWith(Number),
      })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(dealConditions(member, input))
      .groupBy(deals.currency),
  );

/** A deal with its lines, the rates it holds for their other currencies, and where it sits. */
const get = reads(view)
  .route({
    summary: 'Get one deal with its product lines, exchange rates, stage, pipeline and board',
  })
  .input(z.object({ id: Id }))
  .output(
    Deal.extend({
      pipelineId: z.string(),
      boardId: z.string(),
      stageName: z.string(),
      probability: z.enum(PROBABILITIES),
      lines: z.array(DealLine),
      rates: z.array(DealRate),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const deal = one(
      await tx
        .select({
          ...dealColumns,
          pipelineId: pipelines.id,
          boardId: pipelines.boardId,
          stageName: stages.name,
          probability: stages.probability,
        })
        .from(deals)
        .innerJoin(stages, eq(stages.id, deals.stageId))
        .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
        .where(and(eq(deals.id, input.id), visibleDeals(member))),
    );

    return {
      ...deal,
      lines: await linesOf(tx, deal.id),
      rates: await ratesOf(tx, deal.id),
    };
  });

const create = callsCore(manage)
  .route({ summary: 'Create a deal in a stage with its lines; may issue an eBarimt receipt' })
  .input(CreateDeal.extend({ conversationProof: z.string().min(1).max(2048).optional() }))
  .output(Deal)
  .handler(({ input, context: { member, inOrg } }) => createDeal(member, inOrg, input));

const update = callsCore(manage)
  .route({
    summary: "Change a deal's fields and payments, only those sent; notifies new assignees",
  })
  .input(UpdateDeal)
  .output(Deal)
  .handler(async ({ input: { id, customerCode, ...fields }, context: { member, inOrg } }) => {
    await assertContacts(member.orgId, fields);

    // A payment in a currency the deal holds no rate for takes today's.
    const rates = fields.foreignPayments
      ? await ratesToTake(
          member.orgId,
          (await withOrg(member.orgId, (tx) => dealFor(tx, member, id))).deal,
          fields.foreignPayments.map((payment) => payment.currency),
        )
      : [];

    // Points it pays with stand in core before it commits; the rest follow in a job.
    return payingPoints(member.orgId, { targetType: 'deal', targetId: id }, (guarded) =>
      inOrg(async (tx, afterCommit) => {
        // An invoice paid meanwhile waits: the payments below start from what it wrote.
        await lockDeal(tx, id);

        const { deal, stage, pipeline } = await dealFor(tx, member, id);

        assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
        await assertTeamRefs(tx, fields);

        if (fields.assignedUserIds) await assertLineAssignees(tx, id, fields.assignedUserIds);

        const payments = typedPayments(
          pipeline.paymentTypes,
          deal.payments,
          fields.payments ?? deal.payments,
        );

        assertPayments(pipeline.paymentTypes, deal, { ...deal, ...fields, payments }, customerCode);
        await keepRates(tx, member, id, rates);

        // Lines already in those currencies count from now on.
        if (rates.length) await refreshTotals(tx, id);

        const updated = one(
          await tx
            .update(deals)
            .set({
              ...fields,
              ...(fields.payments && { payments }),
              ...(fields.labelIds && {
                labelIds: await labelsInPipeline(tx, pipeline.id, fields.labelIds),
              }),
              updatedBy: member.userId,
            })
            .where(eq(deals.id, id))
            .returning(dealColumns),
        );

        await publishChanges(tx, member, deal, updated);

        // Pricing, the coupon and the vouchers follow who the deal is for, as they follow its lines.
        if (updated.customerId !== deal.customerId || updated.companyId !== deal.companyId) {
          afterCommit(() => followLines(member.orgId, id, member));
        }

        await payPointsFirst(tx, member.orgId, { targetType: 'deal', targetId: id }, guarded);

        return updated;
      }),
    );
  });

/** Leaving a refund stage pays its points again: they stand in core before the move commits. */
const move = callsCore(manage)
  .route({
    summary: 'Move a deal to a stage, before a deal or last; may issue or return eBarimt receipts',
  })
  .input(MoveDeal)
  .output(Deal)
  .handler(({ input, context: { member, inOrg } }) => {
    const target = { targetType: 'deal' as const, targetId: input.id };

    return payingPoints(member.orgId, target, (guarded) =>
      inOrg(async (tx, afterCommit) => {
        const moved = await moveDeal(tx, member, input, afterCommit);

        await payPointsFirst(tx, member.orgId, target, guarded);

        return moved;
      }),
    );
  });

const copy = writes(manage)
  .route({
    summary: 'Copy a deal with its lines and checklists into the same stage, with a new number',
  })
  .input(z.object({ id: Id }))
  .output(Deal)
  .handler(({ input, context: { tx, member, afterCommit } }) =>
    copyDeal(tx, member, input.id, afterCommit),
  );

const watch = writes(view)
  .route({ summary: 'Start or stop watching a deal, to hear about its changes' })
  .input(z.object({ id: Id, watching: z.boolean() }))
  .output(Deal.pick({ id: true, watcherIds: true }))
  .handler(async ({ input, context: { tx, member } }) => {
    await dealFor(tx, member, input.id);

    const change = input.watching
      ? sql`array(select distinct unnest(array_append(${deals.watcherIds}, ${member.userId})))`
      : sql`array_remove(${deals.watcherIds}, ${member.userId})`;

    return one(
      await tx
        .update(deals)
        .set({ watcherIds: change })
        .where(eq(deals.id, input.id))
        .returning({ id: deals.id, watcherIds: deals.watcherIds }),
    );
  });

const remove = writes(permission('deal.remove'))
  .route({
    summary: 'Delete a deal for good, refunding its loyalty points and releasing its vouchers',
  })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    const { deal } = await dealFor(tx, member, input.id);

    // What it earned and was paid with goes back once it is gone.
    await queueRestate(tx, member.orgId, { targetType: 'deal', targetId: deal.id });
    await removeDealVouchers(tx, deal.id, member);
    await tx.update(deals).set({ parentId: null }).where(eq(deals.parentId, deal.id));
    await tx.delete(deals).where(eq(deals.id, deal.id));
    await audit(tx, member.userId, {
      action: 'deal.removed',
      targetType: 'deal',
      targetId: deal.id,
      label: deal.name,
    });

    return { id: deal.id };
  });

export const dealProcedures = {
  fromConversation,
  list,
  totals,
  get,
  create,
  update,
  move,
  copy,
  watch,
  ...archiveProcedures,
  remove,
  ...stageHistoryProcedures,
  ...propertyProcedures,
  ...timelineProcedures,
  ...transferProcedures,
};
