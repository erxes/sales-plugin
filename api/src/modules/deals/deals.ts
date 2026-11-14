import { and, asc, count, eq, isNull, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { labelsInPipeline } from '#/modules/labels/labels.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { assertStageAllows, stageFor } from '#/modules/pipelines/visibility.ts';
import { columnsOf, found, Id } from '#/modules/shared.ts';
import { assertContacts } from './catalog.ts';
import { createDeal } from './create.ts';
import { dealColumns, dealFor, notifyAssigned } from './deals.service.ts';
import { dealConditions, listDeals } from './list.ts';
import { copyDeal, moveDeal } from './move.ts';
import { CreateDeal, DealFilters, UpdateDeal } from './schemas.ts';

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
  .handler(({ input: { cursor, limit, ...filters }, context: { tx, member } }) =>
    listDeals(tx, member, filters, { cursor, limit }),
  );

/** Count and amount by currency of the deals the filters match. */
const totals = reads(view)
  .input(DealFilters)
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

/** A deal with its lines and where it sits. */
const get = reads(view)
  .input(z.object({ id: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { deal, stage, pipeline } = await dealFor(tx, member, input.id);
    const { orgId: _orgId, ...fields } = deal;

    return {
      ...fields,
      pipelineId: pipeline.id,
      boardId: pipeline.boardId,
      stageName: stage.name,
      lines: await tx
        .select(columnsOf(dealLines))
        .from(dealLines)
        .where(eq(dealLines.dealId, deal.id))
        .orderBy(asc(dealLines.order), asc(dealLines.createdAt)),
    };
  });

const create = callsCore(manage)
  .input(CreateDeal)
  .handler(({ input, context: { member, inOrg } }) => createDeal(member, inOrg, input));

const update = callsCore(manage)
  .input(UpdateDeal)
  .handler(async ({ input: { id, ...fields }, context: { member, inOrg } }) => {
    await assertContacts(member.orgId, fields);

    return inOrg(async (tx) => {
      const { deal, stage, pipeline } = await dealFor(tx, member, id);

      assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
      await assertTeamRefs(tx, fields);

      const updated = one(
        await tx
          .update(deals)
          .set({
            ...fields,
            ...(fields.labelIds && {
              labelIds: await labelsInPipeline(tx, pipeline.id, fields.labelIds),
            }),
            updatedBy: member.userId,
          })
          .where(eq(deals.id, id))
          .returning(),
      );

      await notifyAssigned(tx, member, updated, deal.assignedUserIds);

      const { orgId: _orgId, ...result } = updated;

      return result;
    });
  });

const move = writes(manage)
  .input(z.object({ id: Id, stageId: Id, order: z.number().optional() }))
  .handler(({ input, context: { tx, member, afterCommit } }) =>
    moveDeal(tx, member, input, afterCommit),
  );

const copy = writes(manage)
  .input(z.object({ id: Id }))
  .handler(({ input, context: { tx, member } }) => copyDeal(tx, member, input.id));

const watch = writes(view)
  .input(z.object({ id: Id, watching: z.boolean() }))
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

const setArchived = (archived: boolean) =>
  writes(permission('deal.archive'))
    .input(z.object({ id: Id }))
    .handler(async ({ input, context: { tx, member } }) => {
      await dealFor(tx, member, input.id);

      return one(
        await tx
          .update(deals)
          .set({ archivedAt: archived ? new Date() : null, updatedBy: member.userId })
          .where(eq(deals.id, input.id))
          .returning(dealColumns),
      );
    });

/** Archives every open deal in the stage. */
const archiveStage = writes(permission('deal.archive'))
  .input(z.object({ stageId: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    await stageFor(tx, member, input.stageId);

    const archived = await tx
      .update(deals)
      .set({ archivedAt: new Date(), updatedBy: member.userId })
      .where(and(eq(deals.stageId, input.stageId), isNull(deals.archivedAt)))
      .returning({ id: deals.id });

    return { archived: archived.length };
  });

const remove = writes(permission('deal.remove'))
  .input(z.object({ id: Id }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { deal } = await dealFor(tx, member, input.id);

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
};
