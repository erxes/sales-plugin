import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { refreshTotals } from './lines.service.ts';

export const dealColumns = columnsOf(deals);

type Stage = typeof stages.$inferSelect;

/** The deal with its stage and pipeline, if the member can see it. */
export const dealFor = async (tx: Tx, member: PluginMember, id: string) => {
  const [row] = await tx
    .select({ deal: deals, stage: stages, pipeline: pipelines })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(and(eq(deals.id, id), visibleDeals(member)));

  if (!row) throw notFound('deal');

  return row;
};

/** A stage with "default tick" marks every line used when a deal enters it. */
export const applyDefaultTick = async (tx: Tx, dealId: string, stage: Stage) => {
  if (!stage.defaultTick) return;

  await tx.update(dealLines).set({ used: true }).where(eq(dealLines.dealId, dealId));
  await refreshTotals(tx, dealId);
};
