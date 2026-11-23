import { and, count, eq, isNull, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { deals } from '#/db/schema/deals.ts';
import { PROBABILITIES, pipelines, stages } from '#/db/schema/pipelines.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { labelsInPipeline } from '#/modules/labels/labels.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { assertStageAllows, stageFor, visibleDeals } from '#/modules/pipelines/visibility.ts';
import { CursorPage, found, Id, inSequence, Removed } from '#/modules/shared.ts';
import { refundRemovedDeal, syncDealPoints } from '#/modules/loyalty/scores/selling.ts';
import { restateDealVouchersQuietly } from '#/modules/loyalty/vouchers/dealRestate.ts';
import { archiveDealVouchers, removeDealVouchers } from '#/modules/loyalty/vouchers/dealSettle.ts';
import { assertContacts } from './catalog.ts';
import { createDeal } from './create.ts';
import { publishArchived, publishChanges } from './activity.ts';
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
  .input(CreateDeal)
  .output(Deal)
  .handler(({ input, context: { member, inOrg } }) => createDeal(member, inOrg, input));

const update = callsCore(manage)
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

    return inOrg(async (tx, afterCommit) => {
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
      await syncDealPoints(tx, member.orgId, { createdBy: member.userId }, id, deal, afterCommit);

      // Pricing, the coupon and the vouchers follow who the deal is for, as they follow its lines.
      if (updated.customerId !== deal.customerId || updated.companyId !== deal.companyId) {
        afterCommit(() => followLines(member.orgId, id, member.userId));
      }

      return updated;
    });
  });

const move = writes(manage)
  .input(MoveDeal)
  .output(Deal)
  .handler(async ({ input, context: { tx, member, afterCommit } }) => {
    const { deal: before } = await dealFor(tx, member, input.id);
    const moved = await moveDeal(tx, member, input, afterCommit);

    await syncDealPoints(
      tx,
      member.orgId,
      { createdBy: member.userId },
      input.id,
      before,
      afterCommit,
    );

    return moved;
  });

const copy = writes(manage)
  .input(z.object({ id: Id }))
  .output(Deal)
  .handler(({ input, context: { tx, member, afterCommit } }) =>
    copyDeal(tx, member, input.id, afterCommit),
  );

const watch = writes(view)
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

/**
 * Archives or restores the deal. Archived while open, it lets go of its vouchers; restored, its
 * holders' free units come back once it commits.
 */
const setArchived = (archived: boolean) =>
  writes(permission('deal.archive'))
    .input(z.object({ id: Id }))
    .output(Deal)
    .handler(async ({ input, context: { tx, member, afterCommit } }) => {
      const { deal, stage } = await dealFor(tx, member, input.id);

      const updated = one(
        await tx
          .update(deals)
          .set({ archivedAt: archived ? new Date() : null, updatedBy: member.userId })
          .where(eq(deals.id, input.id))
          .returning(dealColumns),
      );

      if (Boolean(deal.archivedAt) !== archived) {
        await publishArchived(tx, member, [updated], archived);

        if (archived) await archiveDealVouchers(tx, deal.id, stage, member.userId);
        else afterCommit(() => restateDealVouchersQuietly(member.orgId, deal.id, member.userId));
      }

      return updated;
    });

/** Archives every deal in the stage not archived yet; open ones let go of their vouchers. */
const archiveStage = writes(permission('deal.archive'))
  .input(z.object({ stageId: Id }))
  .output(z.object({ archived: z.number() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { stage } = await stageFor(tx, member, input.stageId);

    const archived = await tx
      .update(deals)
      .set({ archivedAt: new Date(), updatedBy: member.userId })
      .where(and(eq(deals.stageId, input.stageId), isNull(deals.archivedAt)))
      .returning({ id: deals.id, name: deals.name });

    await publishArchived(tx, member, archived, true);
    await inSequence(archived, (deal) => archiveDealVouchers(tx, deal.id, stage, member.userId));

    return { archived: archived.length };
  });

const remove = writes(permission('deal.remove'))
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member, afterCommit } }) => {
    const { deal } = await dealFor(tx, member, input.id);

    await refundRemovedDeal(
      tx,
      member.orgId,
      { dealId: deal.id, via: { createdBy: member.userId } },
      afterCommit,
    );
    await removeDealVouchers(tx, deal.id, member.userId);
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
  list,
  totals,
  get,
  create,
  update,
  move,
  copy,
  watch,
  archive: setArchived(true),
  restore: setArchived(false),
  archiveStage,
  remove,
  ...stageHistoryProcedures,
  ...propertyProcedures,
  ...timelineProcedures,
  ...transferProcedures,
};
