import { ORPCError } from '@orpc/server';
import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos } from '#/db/schema/pos.ts';
import { assertTeams } from '#/modules/teams/teams.service.ts';
import { holdsAt } from './check.ts';
import { AUDIENCE_FIELDS, type PlanInput, type ReachInput } from './schemas.ts';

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

/** The audience lists, each empty: a base price holds for anyone. */
const anyone = Object.fromEntries(AUDIENCE_FIELDS.map((field) => [field, [] as string[]]));

/**
 * The plan as it saves. Base prices are set before anyone buys, so they keep no buyers or
 * brokers; a POS base price holds at a POS, which has no board, pipeline or stage, and a
 * pipeline base price takes no stage, since a line takes its price wherever it is added.
 */
const planRowOf = (plan: PlanInput): PlanInput => {
  switch (plan.priority) {
    case 'posBase':
      return { ...plan, ...anyone, boardId: null, pipelineId: null, stageId: null };
    case 'pipelineBase':
      return { ...plan, ...anyone, stageId: null };
    default:
      return plan;
  }
};

/** The plan's row as it saves, once its teams and deal scope are checked. */
export const planValues = async (tx: Tx, plan: PlanInput) => {
  const row = planRowOf(plan);

  await assertTeams(tx, 'branch', row.branchIds);
  await assertTeams(tx, 'department', row.departmentIds);
  await assertDealScope(tx, row);

  return row;
};

/** The POS a plan being edited prices at: none for a pipeline base price, which prices deals. */
export const reachOf = async (tx: Tx, plan: z.infer<typeof ReachInput>) => {
  if (plan.priority === 'pipelineBase') return [];

  return tx
    .select({ id: pos.id, name: pos.name })
    .from(pos)
    .where(
      holdsAt(
        {
          boardId: plan.boardId,
          pipelineId: plan.pipelineId,
          stageId: plan.stageId,
          branchIds: sql`${sql.param(plan.branchIds)}::text[]`,
          departmentIds: sql`${sql.param(plan.departmentIds)}::text[]`,
        },
        { branchId: pos.branchId, departmentId: pos.departmentId },
      ),
    )
    .orderBy(pos.name);
};
