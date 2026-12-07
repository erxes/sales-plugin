import { ORPCError } from '@orpc/server';
import { type Tx, withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { mapInSequence } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { pointsPaying, salesWallets } from '../wallets.ts';
import { planOf, spendsOf } from './plan.ts';
import { ownerIn } from './purchases.ts';
import { GONE_WALLET, restate } from './restate.ts';
import {
  committedOf,
  keyOf,
  lease,
  lockRecord,
  releaseLeases,
  type SettleKey,
  settleKey,
  settlementsOf,
  type Target,
  underRecordLock,
} from './settlements.ts';

// Paying with points before the save commits: a save whose record pays more with points than
// core holds for it stops in its transaction (`checkPointsPaid`), pays them in core, and runs
// again. Core refusing stops the save; a save that fails after paying gives them back; a save
// that never finishes leaves its payments leased, and the healing pass gives them back.

interface Paying {
  walletId: string;
  /** The record's owners: the wallet's owner type picks whose points pay. */
  owners: Owner[];
  amount: number;
  totalAmount: number;
}

/** The save stopped: these payments must stand in core before it commits. */
export class PointsFirst extends Error {
  readonly paying: Paying[];

  constructor(paying: Paying[]) {
    super('Points are paid before the save commits');
    this.paying = paying;
  }
}

/**
 * The last step of a save's transaction: every payment with points the record makes stands in
 * core, at least as much as it pays now, or the save stops with `PointsFirst`. Payments it lowers
 * or takes off follow once it commits (the restate job). Releases the payments this save leased.
 */
export const checkPointsPaid = async (tx: Tx, target: Target) => {
  const plan = await planOf(tx, target);

  // What core holds is read after the record's running restate, and none starts until this commits.
  if (spendsOf(plan).length) await lockRecord(tx, target);

  const known = await settlementsOf(tx, target);

  const raised = spendsOf(plan).flatMap((spend): Paying[] => {
    // Whichever of the record's owners the wallet's points are.
    const stands = known.find(
      (row) =>
        row.direction === 'spend' &&
        row.walletId === spend.walletId &&
        plan.owners.some(
          (owner) => owner.ownerType === row.ownerType && owner.ownerId === row.ownerId,
        ),
    );

    return stands && stands.error === null && stands.amount >= spend.amount
      ? []
      : [{ ...spend, owners: plan.owners, totalAmount: plan.totalAmount }];
  });

  if (raised.length) throw new PointsFirst(raised);

  await releaseLeases(tx, target);
};

/** What the record pays goes back to what it stands at once committed. Never throws. */
const restoreQuietly = (orgId: string, target: Target) =>
  restate(orgId, target, { force: true, spendsOnly: true }).catch((error: unknown) => {
    logger.error({ err: error, orgId, ...target }, 'points paid for a failed save not restored');
  });

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** Each payment's key: the owner whose points its wallet holds; refused when it can't be paid. */
const keysOf = async (orgId: string, target: Target, paying: Paying[]) => {
  const wallets = await salesWallets(orgId);

  return paying.map(({ walletId, owners, amount, totalAmount }) => {
    const wallet = wallets.find((candidate) => candidate.id === walletId);

    if (!wallet) throw refuse(GONE_WALLET);

    const owner = ownerIn(owners, wallet);

    if (!owner) {
      throw refuse(
        `"${wallet.name}" holds ${wallet.ownerType} points: give the sale its ${wallet.ownerType} to pay with them`,
      );
    }

    const key: SettleKey = { ...target, walletId, ...owner, direction: 'spend', ruleRef: '' };

    return { key, amount, totalAmount, wallet };
  });
};

/**
 * Leases the payments, then pays each in core under the record's lock, priced from what its key
 * stood at for the record as committed (`pointsPaying`); a refusal gives back what was paid and
 * throws.
 */
const payFirst = async (orgId: string, target: Target, paying: Paying[]) => {
  const keyed = await keysOf(orgId, target, paying);

  await withOrg(orgId, (tx) => lease(tx, orgId, keyed));

  const refusals = await underRecordLock(orgId, target, async (tx) => {
    const known = await settlementsOf(tx, target);

    return mapInSequence(keyed, async ({ key, amount, totalAmount, wallet }) => {
      const row = known.find((candidate) => keyOf(candidate) === keyOf(key));
      const points = pointsPaying(committedOf(row), amount, wallet);
      const { refused } = await settleKey(tx, orgId, key, { points, amount, totalAmount });

      return refused;
    });
  });

  const refused = refusals.find((refusal) => refusal !== null);

  if (refused) {
    await restoreQuietly(orgId, target);

    throw refused;
  }
};

const ATTEMPTS = 3;

const attempt = async <T>(
  orgId: string,
  target: Target,
  save: () => Promise<T>,
  tried: number,
): Promise<T> => {
  try {
    return await save();
  } catch (error) {
    if (error instanceof PointsFirst && tried < ATTEMPTS) {
      await payFirst(orgId, target, error.paying);

      return attempt(orgId, target, save, tried + 1);
    }

    // It paid with points, then didn't save: they go back to what the record stands at.
    if (tried > 1) await restoreQuietly(orgId, target);

    if (error instanceof PointsFirst) {
      throw new ORPCError('CONFLICT', {
        message: 'Its payments changed while points were taken: save it again',
      });
    }

    throw error;
  }
};

/**
 * Runs a save that may pay with points (`save` ends with `checkPointsPaid` in its transaction).
 * Core refusing the points stops it; it commits only once core holds them.
 */
export const savePayingPoints = <T>(orgId: string, target: Target, save: () => Promise<T>) =>
  attempt(orgId, target, save, 1);
