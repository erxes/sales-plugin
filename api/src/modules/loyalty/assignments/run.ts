import type { PluginJobDelivery } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { loyaltyAssignmentRuns as runs, loyaltyAssignments } from '#/db/schema/assignments.ts';
import { logger } from '#/logger.ts';
import { Id } from '#/modules/shared.ts';
import { runInOrg } from '#/orpc.ts';
import { programsNamed } from '../programs.ts';
import { assignmentColumns, assignmentFor } from './assignments.service.ts';
import { audiencePage } from './audience.ts';
import { awardBatch, awardedOf } from './batch.ts';
import { giveInCore, prepareReward } from './rewards.ts';
import { type AssignmentRun, isDue, queueBatch, runColumns, startRun, stopRun } from './queue.ts';

// The `loyalty.assign` job: core's hourly delivery starts the assignments that are due, and each
// batch of a run comes as one with the run's step. Core is asked outside any transaction: for
// the page's owners, for the programme, and for the points or tier it gives each of them.

/** A run's next batch: the run, and the cursor the batch starts at. */
const Step = z.object({ runId: Id, cursor: z.string().nullable() });

type Step = z.infer<typeof Step>;

/** The run and its assignment, if `step` is still the run's next batch. */
const loadStep = (orgId: string, step: Step) =>
  runInOrg(orgId, async (tx) => {
    const [run] = await tx.select(runColumns).from(runs).where(eq(runs.id, step.runId));

    if (run?.status !== 'running' || run.cursor !== step.cursor) return null;

    return { run, assignment: await assignmentFor(tx, run.assignmentId) };
  });

/**
 * One batch of a run. A paused assignment's run waits at its step until it is active again. Core
 * out of reach fails the job, so core delivers the step again, and the hourly tick after its
 * last try; any other failure of the batch as a whole ends the run with the error.
 */
const runStep = async (orgId: string, step: Step) => {
  const loaded = await loadStep(orgId, step);

  if (!loaded || loaded.assignment.status === 'draft') return;

  const { run, assignment } = loaded;

  try {
    if (assignment.status === 'archived') throw new Error('Archived before it finished');

    const page = await audiencePage(orgId, assignment, run.cursor);
    const programs = await programsNamed(orgId, [assignment.programId]);

    const { reward, done } = await runInOrg(orgId, async (tx) => ({
      reward: await prepareReward(tx, assignment, programs),
      done: await awardedOf(tx, { assignment, page }),
    }));

    const owed = page.ownerIds.filter((ownerId) => !done.has(ownerId));
    const given = await giveInCore(orgId, reward, assignment, owed);

    await runInOrg(orgId, (tx) => awardBatch(tx, orgId, { run, assignment, page, reward, given }));
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'SERVICE_UNAVAILABLE') throw error;

    logger.error(
      { err: error, orgId, assignmentId: assignment.id, runId: run.id },
      'loyalty assignment run failed',
    );
    await runInOrg(orgId, (tx) =>
      stopRun(tx, run.id, error instanceof Error ? error.message : String(error)),
    );
  }
};

/**
 * The hourly tick: ends daily assignments past their end, starts the ones due, and queues again
 * the step of each run going, which core adds only when that step's job was lost.
 */
export const startDueRuns = (orgId: string, now = new Date()) =>
  runInOrg(orgId, async (tx): Promise<AssignmentRun[]> => {
    const active = await tx
      .select(assignmentColumns)
      .from(loyaltyAssignments)
      .where(eq(loyaltyAssignments.status, 'active'))
      .for('update');

    if (!active.length) return [];

    const ids = active.map(({ id }) => id);

    const ended = active.flatMap((assignment) =>
      assignment.schedule === 'daily' && assignment.endsAt && assignment.endsAt <= now
        ? [assignment.id]
        : [],
    );

    if (ended.length) {
      await tx
        .update(loyaltyAssignments)
        .set({ status: 'done' })
        .where(inArray(loyaltyAssignments.id, ended));
    }

    const going = await tx
      .select(runColumns)
      .from(runs)
      .where(and(eq(runs.status, 'running'), inArray(runs.assignmentId, ids)));

    const busy = new Set(going.map((run) => run.assignmentId));
    const due = active.filter((assignment) => !busy.has(assignment.id) && isDue(assignment, now));

    // One query at a time: they share the transaction.
    await going.reduce<Promise<unknown>>(
      (previous, run) => previous.then(() => queueBatch(tx, orgId, run)),
      Promise.resolve(),
    );

    return due.reduce<Promise<AssignmentRun[]>>(
      async (started, assignment) => [
        ...(await started),
        await startRun(tx, orgId, assignment.id, null, now),
      ],
      Promise.resolve([]),
    );
  });

/** `loyalty.assign`: core's hourly delivery starts what is due; one with a step runs that batch. */
export const runAssignJob = async (job: PluginJobDelivery) => {
  const step = Step.safeParse(job.payload);

  if (step.success) {
    await runStep(job.orgId, step.data);

    return;
  }

  await startDueRuns(job.orgId);
};
