import { ORPCError } from '@orpc/server';
import type { Tx } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { mapInSequence } from '#/modules/shared.ts';
import { pointsFor, salesWallets } from '../wallets.ts';
import { planOf, spendsOf } from './plan.ts';
import { GONE_WALLET, restate } from './restate.ts';
import {
  keyOf,
  lease,
  releaseLeases,
  type SettleKey,
  settleKey,
  settlementsOf,
  type Target,
} from './settlements.ts';

// Paying with points before the save commits: a save whose record pays more with points than
// core holds for it stops in its transaction (`checkPointsPaid`), pays them in core, and runs
// again. Core refusing stops the save; a save that fails after paying gives them back; a save
// that never finishes leaves its payments leased, and the healing pass gives them back.

interface Paying {
  key: SettleKey;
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
  const owner = plan.owner;
  const known = await settlementsOf(tx, target);

  const raised = owner
    ? spendsOf(plan).flatMap((spend): Paying[] => {
        const key: SettleKey = {
          ...target,
          walletId: spend.walletId,
          ...owner,
          direction: 'spend',
          ruleRef: '',
        };

        const stands = known.find((row) => keyOf(row) === keyOf(key));

        return stands && stands.error === null && stands.amount >= spend.amount
          ? []
          : [{ key, amount: spend.amount, totalAmount: plan.totalAmount }];
      })
    : [];

  if (raised.length) throw new PointsFirst(raised);

  await releaseLeases(tx, target);
};

/** What the record pays goes back to what it stands at once committed. Never throws. */
const restoreQuietly = (orgId: string, target: Target) =>
  restate(orgId, target, { force: true, spendsOnly: true }).catch((error: unknown) => {
    logger.error({ err: error, orgId, ...target }, 'points paid for a failed save not restored');
  });

/** Leases the payments, then pays each in core; a refusal gives back what was paid and throws. */
const payFirst = async (orgId: string, target: Target, paying: Paying[]) => {
  await lease(orgId, paying);

  const wallets = await salesWallets(orgId);

  const refusals = await mapInSequence(paying, async ({ key, amount, totalAmount }) => {
    const wallet = wallets.find((candidate) => candidate.id === key.walletId);

    if (!wallet) return new ORPCError('BAD_REQUEST', { message: GONE_WALLET });

    const points = pointsFor(amount, wallet);
    const { refused } = await settleKey(orgId, key, { points, amount, totalAmount });

    return refused;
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
