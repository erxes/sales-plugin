import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { assertTeams } from '#/modules/teams/teams.service.ts';
import { AUDIENCE_FIELDS, type PlanInput } from './schemas.ts';

const refused = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** The board, pipeline and stage exist, and each sits in the one before it. */
const assertDealScope = async (tx: Tx, plan: PlanInput) => {
  if (plan.boardId) {
    const [board] = await tx
      .select({ id: boards.id })
      .from(boards)
      .where(eq(boards.id, plan.boardId));

    if (!board) throw refused('No such board');
  }

  if (plan.pipelineId) {
    const [pipeline] = await tx
      .select({ boardId: pipelines.boardId })
      .from(pipelines)
      .where(eq(pipelines.id, plan.pipelineId));

    if (!pipeline) throw refused('No such pipeline');

    if (plan.boardId && pipeline.boardId !== plan.boardId) {
      throw refused('The pipeline is on another board');
    }
  }

  if (plan.stageId) {
    if (!plan.pipelineId) throw refused('Choose the pipeline of the stage');

    const [stage] = await tx
      .select({ id: stages.id })
      .from(stages)
      .where(and(eq(stages.id, plan.stageId), eq(stages.pipelineId, plan.pipelineId)));

    if (!stage) throw refused('The stage is not in the pipeline');
  }
};

/**
 * The plan's row as it saves: a base plan prices for anyone, since its prices are set before
 * anyone buys, so it keeps no buyers or brokers.
 */
export const planValues = async (tx: Tx, plan: PlanInput) => {
  await assertTeams(tx, 'branch', plan.branchIds);
  await assertTeams(tx, 'department', plan.departmentIds);
  await assertDealScope(tx, plan);

  if (plan.priority === 'posBase' || plan.priority === 'pipelineBase') {
    return {
      ...plan,
      ...Object.fromEntries(AUDIENCE_FIELDS.map((field) => [field, [] as string[]])),
    };
  }

  return plan;
};
