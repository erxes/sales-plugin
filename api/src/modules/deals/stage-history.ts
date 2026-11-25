import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dealStageChanges } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { reads } from '#/orpc.ts';
import { columnsOf, Id } from '#/modules/shared.ts';
import { dealFor } from './deals.service.ts';

type Stage = Pick<typeof stages.$inferSelect, 'id' | 'probability'>;

/**
 * Records the deal entering `to`, from `from`, or from nowhere when it was made there. It is
 * dated with the deal's `stageChangedAt`, so the last entry always says since when.
 */
export const recordStageEntry = async (
  tx: Tx,
  member: PluginMember,
  deal: { id: string; stageChangedAt: Date },
  from: Stage | null,
  to: Stage,
) => {
  await tx.insert(dealStageChanges).values({
    orgId: member.orgId,
    dealId: deal.id,
    fromStageId: from?.id ?? null,
    stageId: to.id,
    probability: to.probability,
    movedBy: member.userId,
    createdAt: deal.stageChangedAt,
  });
};

const fromStages = alias(stages, 'from_stages');

const StageChange = createSelectSchema(dealStageChanges).omit({ orgId: true }).extend({
  /** The stage's and its pipeline's names now; null once the stage is deleted. */
  stageName: z.string().nullable(),
  pipelineId: z.string().nullable(),
  pipelineName: z.string().nullable(),
  fromStageName: z.string().nullable(),
});

/** Each stage the deal entered and who moved it there, oldest first. */
const stageHistory = reads(permission('deal.view'))
  .route({ summary: 'List each stage a deal entered, from where and who moved it, oldest first' })
  .input(z.object({ id: Id }))
  .output(z.array(StageChange))
  .handler(async ({ input, context: { tx, member } }) => {
    const { deal } = await dealFor(tx, member, input.id);

    return tx
      .select({
        ...columnsOf(dealStageChanges),
        stageName: stages.name,
        pipelineId: pipelines.id,
        pipelineName: pipelines.name,
        fromStageName: fromStages.name,
      })
      .from(dealStageChanges)
      .leftJoin(stages, eq(stages.id, dealStageChanges.stageId))
      .leftJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .leftJoin(fromStages, eq(fromStages.id, dealStageChanges.fromStageId))
      .where(eq(dealStageChanges.dealId, deal.id))
      .orderBy(asc(dealStageChanges.createdAt));
  });

export const stageHistoryProcedures = { stageHistory };
