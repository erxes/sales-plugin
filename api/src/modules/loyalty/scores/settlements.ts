import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNotNull, isNull, lte, type SQL, sql } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import {
  type EarnBasis,
  loyaltySettlements,
  type OwnerType,
  type SettleDirection,
  type SettledTarget,
} from '#/db/schema/loyalty.ts';
import { columnsOf, inSequence } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';

// What a record stands at in core, key by key, and the one call that changes it: core's
// `loyalty.settle`, which writes only the difference to what stands. Sales keeps each key's
// answer, so a record that changes owner, payments or campaigns sets the keys it left to zero.

export interface Target {
  targetType: SettledTarget;
  targetId: string;
}

/** One key of core's settle: the record, the wallet, the owner, the direction and the campaign. */
export interface SettleKey extends Target {
  walletId: string;
  ownerType: OwnerType;
  ownerId: string;
  direction: SettleDirection;
  /** The campaign of an earning; empty for a payment. */
  ruleRef: string;
}

const columns = columnsOf(loyaltySettlements);

const s = loyaltySettlements;

export const keyOf = (key: SettleKey) =>
  [key.walletId, key.ownerType, key.ownerId, key.direction, key.ruleRef].join(':');

const keyIs = (key: SettleKey): SQL | undefined =>
  and(
    eq(s.targetType, key.targetType),
    eq(s.targetId, key.targetId),
    eq(s.walletId, key.walletId),
    eq(s.ownerType, key.ownerType),
    eq(s.ownerId, key.ownerId),
    eq(s.direction, key.direction),
    eq(s.ruleRef, key.ruleRef),
  );

/**
 * One restate, or paying save, of a record at a time: a job never settles over a payment a save
 * is committing, nor an older state of the record after a newer job. A restate holds it for its
 * whole run; a save that pays with points, from reading what core holds to its commit.
 */
export const lockRecord = (tx: Tx, target: Target) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`sales.loyalty_record:${target.targetType}:${target.targetId}`}, 0))`,
  );

/**
 * After the record's lock, in a restate: one restate of these owners at a time until it commits,
 * so a decision that reads the owner's other records (a first purchase) sees what the last one
 * earned. Taken in one order, so two restates never wait for each other.
 */
export const lockOwners = (tx: Tx, owners: Owner[]) =>
  inSequence(
    owners.map((owner) => `sales.loyalty_owner:${owner.ownerType}:${owner.ownerId}`).toSorted(),
    (name) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`),
  );

/**
 * Runs `work` under the record's lock, reading and writing on the transaction that holds it: a
 * holder never waits for a second connection, so lock holders can't take the whole pool and wait
 * for one more. When `work` fails part way (core out of reach), what core answered before stays,
 * and the failure is thrown once that commits.
 */
export const underRecordLock = async <T>(
  orgId: string,
  target: Target,
  work: (tx: Tx) => Promise<T>,
) => {
  const outcome = await withOrg(orgId, async (tx) => {
    await lockRecord(tx, target);

    try {
      return { done: true as const, value: await work(tx) };
    } catch (error) {
      return { done: false as const, error };
    }
  });

  if (!outcome.done) throw outcome.error;

  return outcome.value;
};

/** Every key the record stands at, in core's last answer. */
export const settlementsOf = (tx: Tx, target: Target) =>
  tx
    .select(columns)
    .from(s)
    .where(and(eq(s.targetType, target.targetType), eq(s.targetId, target.targetId)));

export type Settlement = Awaited<ReturnType<typeof settlementsOf>>[number];

const conflictTarget = [
  s.orgId,
  s.targetType,
  s.targetId,
  s.walletId,
  s.ownerType,
  s.ownerId,
  s.direction,
  s.ruleRef,
];

/** Keeps what the key stands at; a key at zero with nothing pending is forgotten. */
const keep = async (
  tx: Tx,
  orgId: string,
  key: SettleKey,
  values: Partial<
    Pick<
      typeof s.$inferInsert,
      'points' | 'amount' | 'wantedAmount' | 'wantedAt' | 'error' | 'earnBasis'
    >
  >,
) => {
  const [kept] = await tx
    .insert(s)
    .values({ ...key, orgId, ...values })
    .onConflictDoUpdate({ target: conflictTarget, set: { ...values, updatedAt: new Date() } })
    .returning(columns);

  if (kept && kept.points === 0 && kept.wantedAt === null && kept.error === null) {
    await tx.delete(s).where(eq(s.id, kept.id));
  }
};

/**
 * Marks the payments a save is about to take, in a transaction that commits before it asks core:
 * until it commits, or for `LEASE_MS` when it never does (a till's sale: `TILL_HOLD_MS`), the
 * restate jobs leave these keys to it. The first lease keeps what the key stood at, for the
 * record as committed (`committedOf`).
 */
export const lease = (tx: Tx, orgId: string, keys: { key: SettleKey; amount: number }[]) =>
  inSequence(keys, ({ key, amount }) =>
    tx
      .insert(s)
      .values({
        ...key,
        orgId,
        wantedAmount: amount,
        wantedAt: new Date(),
        priorPoints: 0,
        priorAmount: 0,
      })
      .onConflictDoUpdate({
        target: conflictTarget,
        set: {
          wantedAmount: amount,
          wantedAt: new Date(),
          priorPoints: sql`case when ${s.wantedAt} is null then ${s.points} else ${s.priorPoints} end`,
          priorAmount: sql`case when ${s.wantedAt} is null then ${s.amount} else ${s.priorAmount} end`,
          updatedAt: new Date(),
        },
      }),
  );

/**
 * What the key stood at for the record as committed: before the save that leased it, if one did
 * and hasn't committed; none: nothing.
 */
export const committedOf = (row: Settlement | undefined) => {
  if (!row) return { points: 0, amount: 0 };

  return row.wantedAt && row.priorPoints !== null && row.priorAmount !== null
    ? { points: row.priorPoints, amount: row.priorAmount }
    : { points: row.points, amount: row.amount };
};

/** No lease: its save committed, or the restate took it over. */
const NO_LEASE = { wantedAmount: null, wantedAt: null, priorPoints: null, priorAmount: null };

/** How long a save owns the payments it leased; past it, the healing pass takes over. */
export const LEASE_MS = 10 * 60_000;

/**
 * How long a till owns the points it took for a sale it hasn't pushed paid. A till works offline
 * for everything but points, so the sale may reach sales days after the cashier took them; until
 * then they stay taken, unless the till gives them back. Past it, the healing pass gives them
 * back and tells the POS's admins (`tillPointsReturned`).
 */
export const TILL_HOLD_MS = 7 * 24 * 60 * 60_000;

/**
 * In the save's transaction: its payments now stand, so the jobs may restate them again. A key
 * paid back to zero is forgotten.
 */
export const releaseLeases = async (tx: Tx, target: Target) => {
  const spends = and(
    eq(s.targetType, target.targetType),
    eq(s.targetId, target.targetId),
    eq(s.direction, 'spend'),
  );

  await tx
    .update(s)
    .set(NO_LEASE)
    .where(and(spends, isNotNull(s.wantedAt)));

  await tx.delete(s).where(and(spends, eq(s.points, 0), isNull(s.error), isNull(s.wantedAt)));
};

/**
 * Clears the leases a restate took over, as it read them: a save or till that leased the key again
 * since keeps its lease. A key at zero with nothing pending goes.
 */
export const dropLeases = (tx: Tx, leases: { key: SettleKey; wantedAt: Date }[]) =>
  inSequence(leases, async ({ key, wantedAt }) => {
    await tx
      .update(s)
      .set(NO_LEASE)
      .where(and(keyIs(key), lte(s.wantedAt, wantedAt)));

    await tx.delete(s).where(and(keyIs(key), eq(s.points, 0), isNull(s.error), isNull(s.wantedAt)));
  });

export interface Wanted {
  /** What should stand for the key, in the wallet's points. */
  points: number;
  /** A payment's money, or an earning's purchase amount. */
  amount: number;
  /** A payment's sale total, which the wallet's share rule reads. */
  totalAmount?: number;
  /** An earning's basis, kept with the key once it earns. */
  basis?: EarnBasis | null;
}

/** Keeps why the key could not be set, without asking core. */
export const noteRefusal = (tx: Tx, orgId: string, key: SettleKey, message: string) =>
  keep(tx, orgId, key, { error: message });

/** Core refused the change: what it said, kept on the key. */
const refusal = (error: unknown) =>
  error instanceof ORPCError && error.status >= 400 && error.status < 500 ? error : null;

/**
 * Sets the key in core to `wanted` and keeps core's answer on `tx`, which holds the record's lock
 * (`underRecordLock`). A refusal (a 4xx) is kept on the key and answered; core out of reach
 * throws, so a job retries.
 */
export const settleKey = async (tx: Tx, orgId: string, key: SettleKey, wanted: Wanted) => {
  try {
    const result = await core
      .forOrg(orgId)
      .loyalty.settle({
        walletId: key.walletId,
        ownerType: key.ownerType,
        ownerId: key.ownerId,
        targetType: key.targetType,
        targetId: key.targetId,
        ruleRef: key.ruleRef || undefined,
        direction: key.direction,
        points: wanted.points,
        purchase: key.direction === 'earn' ? { amount: wanted.amount } : undefined,
        totalAmount:
          key.direction === 'spend' && wanted.totalAmount ? wanted.totalAmount : undefined,
      })
      .catch(passCoreError('loyalty'));

    await keep(tx, orgId, key, {
      points: result.points,
      amount: wanted.amount,
      error: null,
      // The basis a key first earned with stays; a key that earns nothing keeps none.
      ...(wanted.basis !== undefined && { earnBasis: result.points ? wanted.basis : null }),
    });

    return { refused: null, points: result.points };
  } catch (error) {
    const refused = refusal(error);

    if (!refused) throw error;

    await keep(tx, orgId, key, { error: refused.message });

    return { refused, points: null };
  }
};
