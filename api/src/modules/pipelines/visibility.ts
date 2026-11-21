import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, or, sql } from 'drizzle-orm';
import { ORPCError } from '@orpc/server';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { isPluginCall } from '#/orpc.ts';
import { deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { colleaguesDeal, inTeams } from '#/modules/teams/teams.service.ts';

/**
 * Pipeline managers see every pipeline, stage and deal; so does another plugin reading for the
 * organisation (accounting posts every won deal), with the read permission the owner approved.
 */
const managesPipelines = (member: PluginMember) =>
  isPluginCall(member) || member.can(permission('pipeline.manage'));

/**
 * Public pipelines; private ones the member is listed on or is in (or
 * supervises) one of their departments or branches; all of them for pipeline
 * managers.
 */
export const visiblePipelines = (member: PluginMember) =>
  managesPipelines(member)
    ? undefined
    : or(
        eq(pipelines.visibility, 'public'),
        sql`${member.userId} = any(${pipelines.memberIds})`,
        inTeams(member.userId, pipelines.departmentIds),
        inTeams(member.userId, pipelines.branchIds),
      );

/** Public stages, and private ones the member is listed on or whose department they are in. */
export const visibleStages = (member: PluginMember) =>
  managesPipelines(member)
    ? undefined
    : or(
        eq(stages.visibility, 'public'),
        sql`${member.userId} = any(${stages.memberIds})`,
        inTeams(member.userId, stages.departmentIds),
      );

/**
 * In a pipeline set to "only own deals" or "only team deals", members see the
 * deals they created, are assigned to or watch, unless listed to see all.
 * Supervisors of the pipeline's departments also see their members' deals;
 * with "only team deals", so does everyone in the same department. Join
 * `stages` and `pipelines` to use it.
 */
export const visibleDeals = (member: PluginMember) =>
  and(
    visiblePipelines(member),
    visibleStages(member),
    managesPipelines(member)
      ? undefined
      : or(
          and(eq(pipelines.onlyOwnDeals, false), eq(pipelines.onlyTeamDeals, false)),
          sql`${member.userId} = any(${pipelines.seeAllUserIds})`,
          eq(deals.createdBy, member.userId),
          sql`${member.userId} = any(${deals.assignedUserIds})`,
          sql`${member.userId} = any(${deals.watcherIds})`,
          colleaguesDeal(
            member.userId,
            pipelines.departmentIds,
            deals.createdBy,
            deals.assignedUserIds,
            pipelines.onlyTeamDeals,
          ),
        ),
  );

/** The pipeline if the member can see it, else NOT_FOUND. */
export const pipelineFor = async (tx: Tx, member: PluginMember, id: string) => {
  const [pipeline] = await tx
    .select(columnsOf(pipelines))
    .from(pipelines)
    .where(and(eq(pipelines.id, id), visiblePipelines(member)));

  if (!pipeline) throw notFound('pipeline');

  return pipeline;
};

/** A stage with its pipeline, if the member can see both. */
export const stageFor = async (tx: Tx, member: PluginMember, id: string) => {
  const [row] = await tx
    .select({ stage: stages, pipeline: pipelines })
    .from(stages)
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(and(eq(stages.id, id), visiblePipelines(member), visibleStages(member)));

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

/**
 * Who may move a deal on from a stage, such as out of Won: anyone, only its exit members, or
 * nobody. Pipeline managers always may.
 */
export const assertStageExit = (
  member: PluginMember,
  stage: Pick<typeof stages.$inferSelect, 'name' | 'exitRule' | 'exitMemberIds'>,
) => {
  if (stage.exitRule === 'anyone' || member.can(permission('pipeline.manage'))) return;

  if (stage.exitRule === 'members' && stage.exitMemberIds.includes(member.userId)) return;

  throw new ORPCError('FORBIDDEN', {
    message:
      stage.exitRule === 'nobody'
        ? `Only pipeline managers may move deals on from ${stage.name}`
        : `Only some members may move deals on from ${stage.name}`,
  });
};
