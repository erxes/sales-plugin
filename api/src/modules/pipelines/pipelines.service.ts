import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { labels, pipelines, stageColor, stages } from '#/db/schema/pipelines.ts';
import { columnsOf } from '#/modules/shared.ts';
import type { StageInput } from './schemas.ts';

export const stageColumns = columnsOf(stages);

export const stagesOf = (tx: Tx, pipelineId: string) =>
  tx
    .select(stageColumns)
    .from(stages)
    .where(eq(stages.pipelineId, pipelineId))
    .orderBy(asc(stages.order), asc(stages.createdAt));

/** Refuses ids that aren't stages of this organisation. */
export const assertStages = async (tx: Tx, ids: string[]) => {
  const wanted = [...new Set(ids)];

  if (!wanted.length) return;

  const rows = await tx.select({ id: stages.id }).from(stages).where(inArray(stages.id, wanted));

  if (rows.length !== wanted.length) {
    throw new ORPCError('BAD_REQUEST', { message: 'No such stage' });
  }
};

/** Fails when any of the stages still has deals, archived ones included. */
export const assertNoDeals = async (tx: Tx, stageIds: string[], what: string) => {
  if (!stageIds.length) return;

  const [used] = await tx
    .select({ id: deals.id })
    .from(deals)
    .where(inArray(deals.stageId, stageIds))
    .limit(1);

  if (used) {
    throw new ORPCError('CONFLICT', {
      message: `Move or delete the deals first: the ${what} has deals`,
    });
  }
};

/**
 * Makes the pipeline's stages match `wanted`, in that order: updates the listed
 * ones, adds new ones and removes the rest, which must have no deals.
 */
export const saveStages = async (
  tx: Tx,
  member: PluginMember,
  pipelineId: string,
  wanted: StageInput[],
) => {
  const keep = wanted.flatMap((stage) => (stage.id ? [stage.id] : []));

  const dropped = await tx
    .select({ id: stages.id })
    .from(stages)
    .where(
      and(eq(stages.pipelineId, pipelineId), keep.length ? notInArray(stages.id, keep) : undefined),
    );

  await assertNoDeals(
    tx,
    dropped.map((stage) => stage.id),
    'stage',
  );

  if (dropped.length) {
    await tx.delete(stages).where(
      inArray(
        stages.id,
        dropped.map((stage) => stage.id),
      ),
    );
  }

  const ordered = wanted.map((stage, order) => ({ ...stage, order }));
  const added = ordered.filter((stage) => !stage.id);

  const updated = await Promise.all(
    ordered.flatMap(({ id, ...fields }) =>
      id
        ? [
            tx
              .update(stages)
              .set(fields)
              .where(and(eq(stages.id, id), eq(stages.pipelineId, pipelineId)))
              .returning({ id: stages.id }),
          ]
        : [],
    ),
  );

  if (updated.some((rows) => !rows.length)) {
    throw new ORPCError('NOT_FOUND', { message: 'No such stage' });
  }

  if (added.length) {
    await tx.insert(stages).values(
      added.map(({ id: _id, ...fields }) => ({
        ...fields,
        color: fields.color ?? stageColor(fields.probability, fields.order),
        pipelineId,
        orgId: member.orgId,
        createdBy: member.userId,
      })),
    );
  }
};

/** A copy of the pipeline, its stages and labels on `boardId`; deals stay where they are. */
export const copyPipeline = async (
  tx: Tx,
  member: PluginMember,
  source: Omit<typeof pipelines.$inferSelect, 'orgId'>,
  boardId: string,
) => {
  const { id: _id, createdAt: _c, updatedAt: _u, lastNumber: _n, ...fields } = source;

  const [copy] = await tx
    .insert(pipelines)
    .values({
      ...fields,
      orgId: member.orgId,
      boardId,
      name: `${source.name} copy`,
      createdBy: member.userId,
    })
    .returning(columnsOf(pipelines));

  if (!copy) throw new ORPCError('INTERNAL_SERVER_ERROR');

  const sourceStages = await stagesOf(tx, source.id);
  const sourceLabels = await tx.select().from(labels).where(eq(labels.pipelineId, source.id));

  if (sourceStages.length) {
    await tx.insert(stages).values(
      sourceStages.map(({ id: _sid, createdAt: _sc, updatedAt: _su, ...stage }) => ({
        ...stage,
        orgId: member.orgId,
        pipelineId: copy.id,
        createdBy: member.userId,
      })),
    );
  }

  if (sourceLabels.length) {
    await tx.insert(labels).values(
      sourceLabels.map(({ id: _lid, createdAt: _lc, ...label }) => ({
        ...label,
        pipelineId: copy.id,
        createdBy: member.userId,
      })),
    );
  }

  return copy;
};
