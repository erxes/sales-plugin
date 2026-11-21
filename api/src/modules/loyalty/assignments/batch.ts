import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyAssignmentAwards as awards,
  loyaltyAssignmentRuns as runs,
  loyaltyAssignments,
} from '#/db/schema/assignments.ts';
import { logger } from '#/logger.ts';
import type { FollowUp } from '#/orpc.ts';
import type { Via } from '../events.ts';
import { requalifyEarners } from '../qualify/run.ts';
import type { Owner } from '../schemas.ts';
import type { LoyaltyAssignment } from './assignments.service.ts';
import type { AudiencePage } from './audience.ts';
import { type AssignmentRun, queueBatch } from './queue.ts';
import { giveReward, type Outcome, prepareReward, type Reward, skipped } from './rewards.ts';

// One batch of a run, in one transaction: each owner of the page not awarded yet gets the reward
// in a savepoint, so one owner's failure undoes only theirs and is recorded with why; then the
// batch adds its counts, moves the cursor on and queues the next. An owner gets an assignment
// once: the award row is unique, and a later run retries only those skipped or failed.

export interface Batch {
  run: AssignmentRun;
  assignment: LoyaltyAssignment;
  page: AudiencePage;
  /** The owners the wallet lets earn its points; every one for other rewards. */
  earning: Set<string>;
}

type Status = 'awarded' | 'skipped' | 'failed';

/** How the ledger, tier log and timeline name an assignment's changes. */
const viaOf = (assignment: LoyaltyAssignment, run: AssignmentRun): Via => ({
  createdBy: run.startedBy ?? assignment.createdBy,
  viaType: 'assignment',
  viaId: assignment.id,
  viaName: assignment.title,
  runId: run.id,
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
      const outcome = batch.earning.has(ownerId)
        ? await giveReward(savepoint, orgId, reward, owner, viaOf(batch.assignment, batch.run))
        : skipped('Not in the wallet’s earning segment');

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
      entryId: null,
      couponId: null,
      tier: null,
    });

    return 'failed';
  }
};

/** The page's owners the assignment has awarded already. */
const awardedOf = async (tx: Tx, batch: Batch) => {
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
 * cursor moved on and does nothing. Once it commits, the owners given points have their tiers
 * follow where earned points count.
 */
export const awardBatch = async (
  tx: Tx,
  orgId: string,
  batch: Batch,
  afterCommit: (work: FollowUp) => void,
) => {
  const [current] = await tx
    .select({ status: runs.status, cursor: runs.cursor })
    .from(runs)
    .where(eq(runs.id, batch.run.id))
    .for('update');

  if (current?.status !== 'running' || current.cursor !== batch.run.cursor) return;

  const reward = await prepareReward(tx, batch.assignment);
  const done = await awardedOf(tx, batch);
  const counts = { awarded: 0, skipped: 0, failed: 0 };
  const ownerType = batch.assignment.ownerType;
  const awardedOwners: Owner[] = [];

  await batch.page.ownerIds
    .filter((ownerId) => !done.has(ownerId))
    .reduce<Promise<unknown>>(
      (previous, ownerId) =>
        previous.then(async () => {
          const status = await awardOwner(tx, orgId, batch, reward, ownerId);

          if (status) counts[status] += 1;

          if (status === 'awarded') awardedOwners.push({ ownerType, ownerId });

          return status;
        }),
      Promise.resolve(),
    );

  await advance(tx, orgId, batch, counts);

  if (reward.kind === 'points' && awardedOwners.length) {
    const change = {
      walletId: reward.wallet.id,
      owners: awardedOwners,
      via: viaOf(batch.assignment, batch.run),
    };

    afterCommit(() => requalifyEarners(orgId, change));
  }
};
