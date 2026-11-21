import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyAssignmentRuns as runs, loyaltyAssignments } from '#/db/schema/assignments.ts';
import { LOYALTY_ASSIGN_JOB } from '#/loyalty-manifest.ts';
import { columnsOf } from '#/modules/shared.ts';
import type { LoyaltyAssignment } from './assignments.service.ts';

// When an assignment runs, and how a run starts, carries on and stops: each batch of a run is one
// `loyalty.assign` job, queued in the transaction that leaves the run ready for it.

export const runColumns = columnsOf(runs);

export type AssignmentRun = Omit<typeof runs.$inferSelect, 'orgId'>;

/** A daily assignment runs again once this long has passed, so an hourly tick keeps its hour. */
const DAILY_GAP_MS = 23 * 60 * 60 * 1000;

/** Whether the assignment's schedule wants a run at `now`. */
export const isDue = (assignment: LoyaltyAssignment, now: Date) => {
  if (assignment.runAt && assignment.runAt > now) return false;

  if (assignment.schedule === 'once') return !assignment.lastRunAt;

  if (assignment.endsAt && assignment.endsAt <= now) return false;

  return !assignment.lastRunAt || assignment.lastRunAt.getTime() <= now.getTime() - DAILY_GAP_MS;
};

/**
 * Queues the run's batch at its cursor; core keeps one queued job per step. `again`: the step was
 * queued before, and a paused run resumes at it.
 */
export const queueBatch = (
  tx: Tx,
  orgId: string,
  run: Pick<AssignmentRun, 'id' | 'cursor'>,
  again = false,
) =>
  enqueueJob(tx, {
    orgId,
    name: LOYALTY_ASSIGN_JOB,
    payload: { runId: run.id, cursor: run.cursor },
    dedupeKey: `${run.id}:${run.cursor ?? 'start'}${again ? `:${String(Date.now())}` : ''}`,
  });

/** The assignment's run that is going, if any. */
export const runningRun = async (tx: Tx, assignmentId: string) => {
  const [run] = await tx
    .select(runColumns)
    .from(runs)
    .where(and(eq(runs.assignmentId, assignmentId), eq(runs.status, 'running')));

  return run;
};

/** Starts a run and queues its first batch. Call it with the assignment locked and no run going. */
export const startRun = async (
  tx: Tx,
  orgId: string,
  assignmentId: string,
  startedBy: string | null,
  now = new Date(),
) => {
  const [run] = await tx
    .insert(runs)
    .values({ orgId, assignmentId, startedBy, startedAt: now })
    .returning(runColumns);

  if (!run) throw new Error('The assignment run was not recorded');

  await tx
    .update(loyaltyAssignments)
    .set({ lastRunAt: now })
    .where(eq(loyaltyAssignments.id, assignmentId));
  await queueBatch(tx, orgId, run);

  return run;
};

/** Ends a going run that can't finish, with why. */
export const stopRun = (tx: Tx, runId: string, error: string) =>
  tx
    .update(runs)
    .set({ status: 'failed', finishedAt: new Date(), error })
    .where(and(eq(runs.id, runId), eq(runs.status, 'running')));
