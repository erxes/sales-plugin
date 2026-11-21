import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { loyaltyWallets } from '#/db/schema/loyalty.ts';
import { LOYALTY_PERIOD_JOB } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { runInOrg } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import type { Via } from '../events.ts';
import { nextDayStart } from '../periods.ts';
import type { Owner } from '../schemas.ts';
import type { TierVia } from '../tiers.ts';
import { walletColumns, walletFor } from '../wallets.service.ts';
import {
  holdings,
  isQualified,
  type Move,
  moveOwner,
  movesOf,
  type QualifiedWallet,
  type QualifyVia,
} from './apply.ts';
import { type Measured, measureOwners, ownersAfter } from './measures.ts';
import { type TierWindow, tierWindow } from './window.ts';

// When tiers are requalified: after a sale, for its owners; after points added outside a sale
// (by hand, an assignment, an automation), for theirs where earned points count; once a day,
// for wallets whose window moves (the hourly period run queues the pass for the organisation's
// next midnight); and when a member saves the settings or asks. A wallet's pass goes through its owners in
// batches, each a job of the period job's name carrying where it stopped; each owner moves in
// a transaction of its own, so one that fails is logged and the rest go on.

/** Owners one step of a wallet's pass reads. */
const TIER_BATCH = 500;

/** The period job's payload for tier work: the day's pass, or one step of a wallet's. */
export const TierJob = z.object({
  tiers: z.union([
    z.literal('daily'),
    z.object({
      walletId: Id,
      /** The last owner done; null starts from the first. */
      after: z.string().nullable(),
      /** The member who asked; null for the daily pass. */
      by: z.string().nullable(),
    }),
  ]),
});

type Step = Exclude<z.infer<typeof TierJob>['tiers'], 'daily'>;

const queueStep = (tx: Tx, orgId: string, step: Step) =>
  enqueueJob(tx, { orgId, name: LOYALTY_PERIOD_JOB, payload: { tiers: step } });

/** Requalifies every owner of the wallet as `by`, a member, in the background. */
export const queueRecalculation = (tx: Tx, orgId: string, walletId: string, by: string) =>
  queueStep(tx, orgId, { walletId, after: null, by });

/** Live wallets whose tiers follow a window that moves with the days. */
const moving = and(
  isNull(loyaltyWallets.archivedAt),
  isNotNull(loyaltyWallets.tierMeasure),
  ne(loyaltyWallets.tierWindow, 'lifetime'),
);

/**
 * Queues the day's pass for the organisation's next midnight. The hourly run asks every time;
 * while one is queued another adds nothing (`dedupeKey`), so it runs once a day.
 */
export const queueDailyTiers = (orgId: string, now: Date) =>
  runInOrg(orgId, async (tx) => {
    const [wallet] = await tx
      .select({ id: loyaltyWallets.id })
      .from(loyaltyWallets)
      .where(moving)
      .limit(1);

    if (!wallet) return;

    await enqueueJob(tx, {
      orgId,
      name: LOYALTY_PERIOD_JOB,
      payload: { tiers: 'daily' },
      runAt: nextDayStart(now),
      dedupeKey: 'tiers:daily',
    });
  });

/** Moves each owner in a transaction of its own; one that fails is logged and waits. */
const moveEach = async (
  orgId: string,
  read: { wallet: QualifiedWallet; window: TierWindow; moves: Move[] },
  by: QualifyVia,
) => {
  const counts = { moved: 0, failed: 0 };

  await read.moves.reduce<Promise<unknown>>(
    (done, move) =>
      done.then(() =>
        runInOrg(orgId, (tx) => moveOwner(tx, orgId, { ...read, move, by })).then(
          (moved) => {
            counts.moved += moved ? 1 : 0;

            return moved;
          },
          (error: unknown) => {
            counts.failed += 1;
            logger.error(
              { err: error, orgId, walletId: read.wallet.id, ownerId: move.owner.ownerId },
              'loyalty tier not requalified',
            );

            return false;
          },
        ),
      ),
    Promise.resolve(),
  );

  return counts;
};

/** One step of a wallet's pass: a batch read at once, then each owner whose tier changes. */
const runStep = async (orgId: string, step: Step) => {
  const read = await runInOrg(orgId, async (tx) => {
    const wallet = await walletFor(tx, step.walletId);

    if (!isQualified(wallet) || wallet.archivedAt) return null;

    const window = tierWindow(wallet);
    const ownerIds = await ownersAfter(tx, wallet, step.after, TIER_BATCH);
    const reached = await measureOwners(tx, wallet, window, ownerIds);
    const moves = movesOf(wallet, ownerIds, reached, await holdings(tx, wallet, ownerIds));

    return { wallet, window, moves, last: ownerIds.length >= TIER_BATCH ? ownerIds.at(-1) : null };
  });

  if (!read) return;

  // A member's pass moves owners at once, as a reset does: no "Tier changed" for each.
  const by = { via: { createdBy: step.by ?? read.wallet.createdBy }, notify: step.by === null };
  const counts = await moveEach(orgId, read, by);

  logger.info({ orgId, walletId: read.wallet.id, ...counts }, 'loyalty tiers requalified');

  const after = read.last;

  if (after) await runInOrg(orgId, (tx) => queueStep(tx, orgId, { ...step, after }));
};

/** The day's pass: a first step for each wallet whose window moves. */
const queueDailySteps = (orgId: string) =>
  runInOrg(orgId, async (tx) => {
    const wallets = await tx.select({ id: loyaltyWallets.id }).from(loyaltyWallets).where(moving);

    await wallets.reduce<Promise<unknown>>(
      (done, wallet) =>
        done.then(() => queueStep(tx, orgId, { walletId: wallet.id, after: null, by: null })),
      Promise.resolve(),
    );
  });

/** Tier work the period job carries (`runs.ts`). */
export const runTierJob = (orgId: string, job: z.infer<typeof TierJob>) =>
  job.tiers === 'daily' ? queueDailySteps(orgId) : runStep(orgId, job.tiers);

/** What a sale asks: its owners requalified, with who made it and the record it was. */
export interface Requalify {
  owners: Owner[];
  /** Only these wallets; none: every live wallet whose tiers follow purchases. */
  walletIds?: string[];
  /** Only wallets whose tiers follow this measure; none: any. */
  measure?: Measured['tierMeasure'];
  via?: Via;
  target?: Pick<TierVia, 'targetType' | 'targetId' | 'targetName'>;
}

const requalifyIn = async (tx: Tx, orgId: string, wallet: QualifiedWallet, request: Requalify) => {
  const ownerIds = [
    ...new Set(
      request.owners
        .filter((owner) => owner.ownerType === wallet.ownerType)
        .map((owner) => owner.ownerId),
    ),
  ];

  if (!ownerIds.length) return;

  const window = tierWindow(wallet);
  const reached = await measureOwners(tx, wallet, window, ownerIds);
  const moves = movesOf(wallet, ownerIds, reached, await holdings(tx, wallet, ownerIds));
  const by = { via: request.via ?? { createdBy: null }, target: request.target, notify: true };

  await moves.reduce<Promise<unknown>>(
    (done, move) => done.then(() => moveOwner(tx, orgId, { wallet, window, move, by })),
    Promise.resolve(),
  );
};

/**
 * After a sale (a deal won or reopened, a POS order paid or returned), or points added: requalifies
 * its owners in each live wallet whose tiers follow purchases, or only in `walletIds` and those
 * following `measure`. Call it once the change, and what it earned, has committed: it runs in its
 * own transaction, and logs a failure rather than throwing it, so the change stands either way.
 */
export const requalifyOwners = (orgId: string, request: Requalify) =>
  runInOrg(orgId, async (tx) => {
    if (request.walletIds?.length === 0 || !request.owners.length) return;

    const wallets = await tx
      .select(walletColumns)
      .from(loyaltyWallets)
      .where(
        and(
          isNull(loyaltyWallets.archivedAt),
          request.measure
            ? eq(loyaltyWallets.tierMeasure, request.measure)
            : isNotNull(loyaltyWallets.tierMeasure),
          request.walletIds ? inArray(loyaltyWallets.id, request.walletIds) : undefined,
        ),
      );

    await wallets
      .filter(isQualified)
      .reduce<Promise<unknown>>(
        (done, wallet) => done.then(() => requalifyIn(tx, orgId, wallet, request)),
        Promise.resolve(),
      );
  }).catch((error: unknown) => {
    logger.warn({ err: error, orgId, owners: request.owners }, 'Loyalty tiers not requalified');
  });

/**
 * Points added outside a sale (by hand, an assignment, an automation): the owners' tiers follow
 * in the wallet when it counts earned points. Call it once the points have committed.
 */
export const requalifyEarners = (
  orgId: string,
  change: { walletId: string; owners: Owner[]; via: Via },
) =>
  requalifyOwners(orgId, {
    owners: change.owners,
    walletIds: [change.walletId],
    measure: 'earned',
    via: change.via,
  });
