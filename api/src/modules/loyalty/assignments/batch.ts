import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyAssignmentAwards as awards,
  loyaltyAssignmentRuns as runs,
  loyaltyAssignments,
} from '#/db/schema/assignments.ts';
import { logger } from '#/logger.ts';
import type { LoyaltyAssignment } from './assignments.service.ts';
import type { AudiencePage } from './audience.ts';
import { type AssignmentRun, queueBatch } from './queue.ts';
import {
  type AssignmentVia,
  giveReward,
  nothingGiven,
  type Outcome,
  type Reward,
} from './rewards.ts';

// One batch of a run, in one transaction: each owner of the page not awarded yet gets the reward
// in a savepoint, so one owner's failure undoes only theirs and is recorded with why; then the
// batch adds its counts, moves the cursor on and queues the next. Points and tiers core gave
// before the transaction (`giveInCore`); the batch records them. An owner gets an assignment
// once: the award row is unique, and a later run retries only those skipped or failed.

export interface Batch {
  run: AssignmentRun;
  assignment: LoyaltyAssignment;
  page: AudiencePage;
  reward: Reward;
  /** What core gave each owner of a points or tier reward. */
  given: Map<string, Outcome>;
}

type Status = 'awarded' | 'skipped' | 'failed';

/** How vouchers' history names an assignment's gifts. */
const viaOf = (assignment: LoyaltyAssignment, run: AssignmentRun): AssignmentVia => ({
  createdBy: run.startedBy ?? assignment.createdBy,
  viaId: assignment.id,
});

/** A savepoint undoes this owner's reward: they were awarded meanwhile. */
class AwardedMeanwhile extends Error {}

/** Writes the owner's award; one already awarded stays as it is. */
const saveAward = (
  tx: Tx,
  orgId: string,
  batch: Batch,
  ownerId: string,
  outcome: Omit<Outcome, 'status'> & { status: Status },
) =>
  tx
    .insert(awards)
    .values({
      orgId,
      assignmentId: batch.assignment.id,
      ownerType: batch.assignment.ownerType,
      ownerId,
      runId: batch.run.id,
      ...outcome,
    })
    .onConflictDoUpdate({
      target: [awards.orgId, awards.assignmentId, awards.ownerType, awards.ownerId],
      set: { runId: batch.run.id, ...outcome, updatedAt: new Date() },
      setWhere: ne(awards.status, 'awarded'),
    })
    .returning({ id: awards.id });

/** One owner: the reward and its award in a savepoint; a failure is recorded with why. */
const awardOwner = async (
  tx: Tx,
  orgId: string,
  batch: Batch,
  reward: Reward,
  ownerId: string,
): Promise<Status | null> => {
  const owner = { ownerType: batch.assignment.ownerType, ownerId };

  try {
    return await tx.transaction(async (savepoint) => {
      const via = { ...viaOf(batch.assignment, batch.run), given: batch.given.get(ownerId) };
      const outcome = await giveReward(savepoint, orgId, reward, owner, via);

      const [saved] = await saveAward(savepoint, orgId, batch, ownerId, outcome);

      if (!saved) throw new AwardedMeanwhile();

      return outcome.status;
    });
  } catch (error) {
    if (error instanceof AwardedMeanwhile) return null;

    logger.error(
      { err: error, orgId, assignmentId: batch.assignment.id, runId: batch.run.id, ownerId },
      'loyalty assignment award failed',
    );
    await saveAward(tx, orgId, batch, ownerId, {
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error),
      ...nothingGiven,
    });

    return 'failed';
  }
};

/** The page's owners the assignment has awarded already. */
export const awardedOf = async (tx: Tx, batch: Pick<Batch, 'assignment' | 'page'>) => {
  if (!batch.page.ownerIds.length) return new Set<string>();

  const rows = await tx
    .select({ ownerId: awards.ownerId })
    .from(awards)
    .where(
      and(
        eq(awards.assignmentId, batch.assignment.id),
        eq(awards.ownerType, batch.assignment.ownerType),
        inArray(awards.ownerId, batch.page.ownerIds),
        eq(awards.status, 'awarded'),
      ),
    );

  return new Set(rows.map((row) => row.ownerId));
};

/** Adds the batch's counts and moves on: the next batch queued, or the run done. */
const advance = async (tx: Tx, orgId: string, batch: Batch, counts: Record<Status, number>) => {
  const next = batch.page.next;

  await tx
    .update(runs)
    .set({
      cursor: next,
      awarded: sql`${runs.awarded} + ${counts.awarded}`,
      skipped: sql`${runs.skipped} + ${counts.skipped}`,
      failed: sql`${runs.failed} + ${counts.failed}`,
      ...(next === null ? { status: 'done' as const, finishedAt: new Date() } : {}),
    })
    .where(eq(runs.id, batch.run.id));

  if (next !== null) {
    await queueBatch(tx, orgId, { id: batch.run.id, cursor: next });

    return;
  }

  // A one-off has reached everyone it will.
  if (batch.assignment.schedule === 'once') {
    await tx
      .update(loyaltyAssignments)
      .set({ status: 'done' })
      .where(
        and(
          eq(loyaltyAssignments.id, batch.assignment.id),
          eq(loyaltyAssignments.status, 'active'),
        ),
      );
  }
};

/**
 * The batch, under the run's lock: a second delivery of the same step waits, then finds the
 * cursor moved on and does nothing.
 */
export const awardBatch = async (tx: Tx, orgId: string, batch: Batch) => {
  const [current] = await tx
    .select({ status: runs.status, cursor: runs.cursor })
    .from(runs)
    .where(eq(runs.id, batch.run.id))
    .for('update');

  if (current?.status !== 'running' || current.cursor !== batch.run.cursor) return;

  const reward = batch.reward;
  const done = await awardedOf(tx, batch);
  const counts = { awarded: 0, skipped: 0, failed: 0 };

  await batch.page.ownerIds
    .filter((ownerId) => !done.has(ownerId))
    .reduce<Promise<unknown>>(
      (previous, ownerId) =>
        previous.then(async () => {
          const status = await awardOwner(tx, orgId, batch, reward, ownerId);

          if (status) counts[status] += 1;

          return status;
        }),
      Promise.resolve(),
    );

  await advance(tx, orgId, batch, counts);
};
