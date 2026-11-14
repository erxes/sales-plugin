import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, or, sql } from 'drizzle-orm';
import { ORPCError } from '@orpc/server';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { notFound } from '#/modules/shared.ts';

/** Public pipelines, private ones the member belongs to, and all of them for pipeline managers. */
export const visiblePipelines = (member: PluginMember) =>
  member.can(permission('pipeline.manage'))
    ? undefined
    : or(eq(pipelines.visibility, 'public'), sql`${member.userId} = any(${pipelines.memberIds})`);

/**
 * In a pipeline set to "only own deals", members see the deals they created,
 * are assigned to or watch, unless they are listed to see all. Join `stages`
 * and `pipelines` to use it.
 */
export const visibleDeals = (member: PluginMember) =>
  and(
    visiblePipelines(member),
    member.can(permission('pipeline.manage'))
      ? undefined
      : or(
          eq(pipelines.onlyOwnDeals, false),
          sql`${member.userId} = any(${pipelines.seeAllUserIds})`,
          eq(deals.createdBy, member.userId),
          sql`${member.userId} = any(${deals.assignedUserIds})`,
          sql`${member.userId} = any(${deals.watcherIds})`,
        ),
  );

/** The pipeline if the member can see it, else NOT_FOUND. */
export const pipelineFor = async (tx: Tx, member: PluginMember, id: string) => {
  const [pipeline] = await tx
    .select()
    .from(pipelines)
    .where(and(eq(pipelines.id, id), visiblePipelines(member)));

  if (!pipeline) throw notFound('pipeline');

  return pipeline;
};

/** A stage with its pipeline, if the member can see the pipeline. */
export const stageFor = async (tx: Tx, member: PluginMember, id: string) => {
  const [row] = await tx
    .select({ stage: stages, pipeline: pipelines })
    .from(stages)
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(and(eq(stages.id, id), visiblePipelines(member)));

  if (!row) throw notFound('stage');

  return row;
};

/** Stage member lists: empty allows everyone; otherwise the member must be listed or manage pipelines. */
export const assertStageAllows = (
  member: PluginMember,
  allowed: string[],
  doing: 'move deals into' | 'edit deals in',
) => {
  if (
    allowed.length &&
    !allowed.includes(member.userId) &&
    !member.can(permission('pipeline.manage'))
  ) {
    throw new ORPCError('FORBIDDEN', { message: `You may not ${doing} this stage` });
  }
};
