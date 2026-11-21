import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob } from '@erxes/plugin-sdk';
import { and, desc, eq, gt, inArray, isNull, lte, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyAccounts,
  loyaltyBalances,
  loyaltyLots,
  loyaltyPeriodRuns,
  loyaltyWallets,
} from '#/db/schema/loyalty.ts';
import { LOYALTY_PERIOD_JOB } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { runInOrg } from '#/orpc.ts';
import { lockBalance } from './accounts.service.ts';
import { applyScoreChange } from './ledger.ts';
import { roundPoints } from './periods.ts';
import { queueDailyTiers, runTierJob, TierJob } from './qualify/run.ts';
import { dueBoundary, resetDueWallets, walletRunVia } from './reset.ts';
import { walletColumns } from './wallets.service.ts';

// The period run: hourly per organisation (the manifest's `loyalty.periods` cron), it releases
// pending lots, expires rolling lots, then resets wallets whose period began. A run with
// nothing to do leaves no record; one that stops at its batch limit carries on as a queued job
// and stays one record.

/** Lots one run moves per step. */
const LOT_BATCH = 500;

/** Enough history to see the last two months of daily work. */
const KEEP_RUNS = 60;

/** Lots of archived wallets wait: an archived wallet takes no ledger writes. */
const liveWallet = notInArray(
  loyaltyLots.walletId,
  sql`(select ${loyaltyWallets.id} from ${loyaltyWallets} where ${loyaltyWallets.archivedAt} is not null)`,
);

const releasable = (now: Date) =>
  and(eq(loyaltyLots.status, 'pending'), lte(loyaltyLots.availableAt, now), liveWallet);

const expirable = (now: Date) =>
  and(
    eq(loyaltyLots.status, 'available'),
    lte(loyaltyLots.expiresAt, now),
    gt(loyaltyLots.remaining, 0),
    liveWallet,
  );

const lotColumns = {
  id: loyaltyLots.id,
  accountId: loyaltyLots.accountId,
  walletId: loyaltyLots.walletId,
};

type LotRef = { id: string; accountId: string; walletId: string };

/** The lot, under its balance's lock, if it still matches `where`. */
const lockedLot = async (
  tx: Tx,
  orgId: string,
  lot: LotRef,
  where: ReturnType<typeof releasable>,
) => {
  await lockBalance(tx, orgId, lot.accountId, lot.walletId);

  const [current] = await tx
    .select({ remaining: loyaltyLots.remaining, entryId: loyaltyLots.entryId })
    .from(loyaltyLots)
    .where(and(eq(loyaltyLots.id, lot.id), where));

  return current;
};

/** A pending lot becomes spendable; the part that pays off debt stops being a lot. */
const releaseLot = (orgId: string, lot: LotRef, now: Date) =>
  runInOrg(orgId, async (tx) => {
    const current = await lockedLot(tx, orgId, lot, releasable(now));

    if (!current) return false;

    const balance = await lockBalance(tx, orgId, lot.accountId, lot.walletId);
    const next = roundPoints(balance.balance + current.remaining);
    const backed = roundPoints(Math.max(0, next) - Math.max(0, balance.balance));

    await tx
      .update(loyaltyBalances)
      .set({ balance: next, pending: roundPoints(balance.pending - current.remaining) })
      .where(eq(loyaltyBalances.id, balance.id));
    await tx
      .update(loyaltyLots)
      .set({
        status: backed > 0 ? 'available' : 'closed',
        remaining: Math.max(0, Math.min(backed, current.remaining)),
      })
      .where(eq(loyaltyLots.id, lot.id));

    return true;
  });

/** What is left of a lot past its date expires, through the ledger; never more than the balance. */
const expireLot = (orgId: string, lot: LotRef, now: Date, runId: string) =>
  runInOrg(orgId, async (tx) => {
    const current = await lockedLot(tx, orgId, lot, expirable(now));

    if (!current) return false;

    const balance = await lockBalance(tx, orgId, lot.accountId, lot.walletId);
    const amount = roundPoints(Math.min(current.remaining, Math.max(0, balance.balance)));

    if (amount <= 0) {
      await tx
        .update(loyaltyLots)
        .set({ remaining: 0, status: 'closed' })
        .where(eq(loyaltyLots.id, lot.id));

      return true;
    }

    const [wallet] = await tx
      .select(walletColumns)
      .from(loyaltyWallets)
      .where(eq(loyaltyWallets.id, lot.walletId));

    const [account] = await tx
      .select({ ownerType: loyaltyAccounts.ownerType, ownerId: loyaltyAccounts.ownerId })
      .from(loyaltyAccounts)
      .where(eq(loyaltyAccounts.id, lot.accountId));

    if (!wallet || !account) return false;

    await applyScoreChange(tx, orgId, {
      walletId: wallet.id,
      owner: account,
      action: 'expire',
      points: -amount,
      via: walletRunVia(wallet, runId),
      description: 'Points expired',
      bypassFreeze: true,
      preventNegative: false,
      lotId: lot.id,
      sourceEntryId: null,
    });

    return true;
  });

/** Moves each lot in its own transaction; one that fails waits for the next run. */
const moveEach = async (
  orgId: string,
  lots: LotRef[],
  move: (lot: LotRef) => Promise<boolean>,
  what: string,
) => {
  const counts = { moved: 0, failed: 0 };

  await lots.reduce<Promise<unknown>>(
    (done, lot) =>
      done.then(() =>
        move(lot).then(
          (moved) => {
            counts.moved += moved ? 1 : 0;

            return moved;
          },
          (error: unknown) => {
            counts.failed += 1;
            logger.error({ err: error, orgId, lotId: lot.id }, `loyalty ${what} failed`);

            return false;
          },
        ),
      ),
    Promise.resolve(),
  );

  return { ...counts, more: lots.length >= LOT_BATCH && counts.failed < lots.length };
};

const dueLots = (orgId: string, where: ReturnType<typeof releasable>) =>
  runInOrg(orgId, (tx) =>
    tx.select(lotColumns).from(loyaltyLots).where(where).orderBy(loyaltyLots.id).limit(LOT_BATCH),
  );

/** Whether a run at `now` has anything to do. */
const hasWork = (orgId: string, now: Date) =>
  runInOrg(orgId, async (tx) => {
    const [lot] = await tx
      .select({ id: loyaltyLots.id })
      .from(loyaltyLots)
      .where(sql`(${releasable(now)}) or (${expirable(now)})`)
      .limit(1);

    if (lot) return true;

    const wallets = await tx
      .select(walletColumns)
      .from(loyaltyWallets)
      .where(isNull(loyaltyWallets.archivedAt));

    return wallets.some((wallet) => dueBoundary(wallet, now));
  });

const startRun = (orgId: string) =>
  runInOrg(orgId, async (tx) => {
    const [run] = await tx
      .insert(loyaltyPeriodRuns)
      .values({ orgId })
      .returning({ id: loyaltyPeriodRuns.id });

    const stale = await tx
      .select({ id: loyaltyPeriodRuns.id })
      .from(loyaltyPeriodRuns)
      .orderBy(desc(loyaltyPeriodRuns.startedAt))
      .offset(KEEP_RUNS);

    if (stale.length) {
      await tx.delete(loyaltyPeriodRuns).where(
        inArray(
          loyaltyPeriodRuns.id,
          stale.map(({ id }) => id),
        ),
      );
    }

    if (!run) throw new Error('The period run was not recorded');

    return run.id;
  });

const Payload = z.object({ runId: z.string().optional() });

/** One batch of a period run, or null when nothing is due. */
export const runPeriods = async (orgId: string, runId?: string) => {
  const now = new Date();

  // Tiers that follow a moving window are requalified once a day, at local midnight.
  if (!runId) await queueDailyTiers(orgId, now);

  if (!runId && !(await hasWork(orgId, now))) return null;

  const id = runId ?? (await startRun(orgId));

  try {
    const released = await moveEach(
      orgId,
      await dueLots(orgId, releasable(now)),
      (lot) => releaseLot(orgId, lot, now),
      'release',
    );

    const expired = await moveEach(
      orgId,
      await dueLots(orgId, expirable(now)),
      (lot) => expireLot(orgId, lot, now, id),
      'expiry',
    );

    const reset = await resetDueWallets(orgId, now, id);
    const more = released.more || expired.more || reset.more;

    await runInOrg(orgId, async (tx) => {
      await tx
        .update(loyaltyPeriodRuns)
        .set({
          batches: sql`${loyaltyPeriodRuns.batches} + 1`,
          released: sql`${loyaltyPeriodRuns.released} + ${released.moved}`,
          expired: sql`${loyaltyPeriodRuns.expired} + ${expired.moved}`,
          reset: sql`${loyaltyPeriodRuns.reset} + ${reset.reset}`,
          failed: sql`${loyaltyPeriodRuns.failed} + ${released.failed + expired.failed + reset.failed}`,
          ...(more ? {} : { status: 'done' as const, finishedAt: new Date() }),
        })
        .where(eq(loyaltyPeriodRuns.id, id));

      // The rest goes on at once, as the same run.
      if (more) {
        await enqueueJob(tx, {
          orgId,
          name: LOYALTY_PERIOD_JOB,
          payload: { runId: id },
          dedupeKey: `${id}:${Date.now()}`,
        });
      }
    });
  } catch (error) {
    await runInOrg(orgId, (tx) =>
      tx
        .update(loyaltyPeriodRuns)
        .set({
          status: 'failed',
          finishedAt: new Date(),
          error: error instanceof Error ? error.message : String(error),
        })
        .where(eq(loyaltyPeriodRuns.id, id)),
    );

    throw error;
  }

  return id;
};

/** `loyalty.periods`: core's hourly delivery, or a run carrying on. */
export const runPeriodJob = async (job: PluginJobDelivery) => {
  const tiers = TierJob.safeParse(job.payload);

  // Tier requalification rides on the period job: the day's pass and each wallet's batches.
  if (tiers.success) {
    await runTierJob(job.orgId, tiers.data);

    return;
  }

  // A malformed payload is a fresh run: retrying it would help nothing.
  await runPeriods(job.orgId, Payload.safeParse(job.payload).data?.runId);
};
