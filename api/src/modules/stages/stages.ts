import { and, asc, count, desc, eq, isNotNull, isNull, type SQL, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { reads, writes } from '#/orpc.ts';
import { assertNoDeals, stageColumns } from '#/modules/pipelines/pipelines.service.ts';
import { Stage, StageChanges } from '#/modules/pipelines/schemas.ts';
import {
  pipelineFor,
  stageFor,
  visibleDeals,
  visibleStages,
} from '#/modules/pipelines/visibility.ts';
import { applyOrder, found, Id, Removed, Reorder, Reordered } from '#/modules/shared.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';

const one = found('stage');
const manage = permission('pipeline.manage');

/** A pipeline's stages in order, each with its open deals' count and total by currency. */
const list = reads(permission('deal.view'))
  .route({
    summary: "List a pipeline's stages in order, with open deal counts and totals per currency",
  })
  .input(z.object({ pipelineId: Id, archived: z.boolean().default(false) }))
  .output(
    z.array(
      Stage.extend({
        dealCount: z.number(),
        amounts: z.array(z.object({ currency: z.string(), amount: z.number() })),
      }),
    ),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    await pipelineFor(tx, member, input.pipelineId);

    const rows = await tx
      .select(stageColumns)
      .from(stages)
      .where(
        and(
          eq(stages.pipelineId, input.pipelineId),
          input.archived ? isNotNull(stages.archivedAt) : isNull(stages.archivedAt),
          visibleStages(member),
        ),
      )
      .orderBy(asc(stages.order), asc(stages.createdAt));

    const totals = await tx
      .select({
        stageId: deals.stageId,
        currency: deals.currency,
        deals: count(deals.id),
        amount: sum(deals.totalAmount).mapWith(Number),
      })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(
        and(
          eq(stages.pipelineId, input.pipelineId),
          isNull(deals.archivedAt),
          visibleDeals(member),
        ),
      )
      .groupBy(deals.stageId, deals.currency);

    return rows.map((stage) => {
      const own = totals.filter((total) => total.stageId === stage.id);

      return {
        ...stage,
        dealCount: own.reduce((all, total) => all + total.deals, 0),
        amounts: own.map(({ currency, amount }) => ({ currency, amount })),
      };
    });
  });

const update = writes(manage)
  .route({ summary: "Change a stage's settings; only the fields sent change" })
  .input(StageChanges)
  .output(Stage)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    await assertTeamRefs(tx, fields);

    return one(
      await tx.update(stages).set(fields).where(eq(stages.id, id)).returning(stageColumns),
    );
  });

const reorder = writes(manage)
  .route({ summary: "Set the order of a pipeline's stages from a list of their ids" })
  .input(Reorder)
  .output(Reordered)
  .handler(({ input, context: { tx } }) => applyOrder(tx, stages, input.ids));

const setArchived = (archived: boolean) =>
  writes(manage)
    .route({ summary: archived ? 'Archive a stage' : 'Restore an archived stage' })
    .input(z.object({ id: Id }))
    .output(Stage)
    .handler(async ({ input, context: { tx } }) =>
      one(
        await tx
          .update(stages)
          .set({ archivedAt: archived ? new Date() : null })
          .where(eq(stages.id, input.id))
          .returning(stageColumns),
      ),
    );

const remove = writes(manage)
  .route({ summary: 'Delete a stage for good; refused while it has deals' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    await assertNoDeals(tx, [input.id], 'stage');

    return one(await tx.delete(stages).where(eq(stages.id, input.id)).returning({ id: stages.id }));
  });

const SORTS = {
  'created-desc': [desc(deals.createdAt)],
  'created-asc': [asc(deals.createdAt)],
  'close-asc': [sql`${deals.closeDate} asc nulls last`],
  'close-desc': [sql`${deals.closeDate} desc nulls last`],
  'amount-desc': [desc(deals.totalAmount)],
  'name-asc': [asc(deals.name)],
} satisfies Record<string, SQL[]>;

/** Rewrites the stage's deal order by one rule, as the column menu's "Sort" does. */
const sortDeals = writes(permission('deal.manage'))
  .route({
    summary: "Re-sort a stage's open deals once by created date, close date, amount or name",
  })
  .input(
    z.object({
      stageId: Id,
      by: z.enum([
        'created-desc',
        'created-asc',
        'close-asc',
        'close-desc',
        'amount-desc',
        'name-asc',
      ]),
    }),
  )
  .output(Reordered)
  .handler(async ({ input, context: { tx, member } }) => {
    await stageFor(tx, member, input.stageId);

    const ordered = await tx
      .select({ id: deals.id })
      .from(deals)
      .where(and(eq(deals.stageId, input.stageId), isNull(deals.archivedAt)))
      .orderBy(...SORTS[input.by], asc(deals.id));

    return applyOrder(
      tx,
      deals,
      ordered.map((deal) => deal.id),
    );
  });

export const stageProcedures = {
  list,
  update,
  reorder,
  archive: setArchived(true),
  restore: setArchived(false),
  remove,
  sortDeals,
};
