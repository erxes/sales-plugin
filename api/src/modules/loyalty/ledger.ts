import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { type EntryAction, loyaltyBalances, loyaltyEntries } from '#/db/schema/loyalty.ts';
import { columnsOf } from '#/modules/shared.ts';
import {
  ensureAccount,
  lockBalance,
  ownerAccount,
  type LoyaltyAccount,
} from './accounts.service.ts';
import { publishPoints, type Via, viaColumns } from './events.ts';
import { addLot, type BalanceRef, takeLots } from './lots.ts';
import { lotExpiry, pendingUntil, roundPoints } from './periods.ts';
import type { Owner, Wallet } from './schemas.ts';
import { activeWallet } from './wallets.service.ts';

// The single place a balance changes: the balance row moves under its lock, the lots follow,
// and the entry records it. Nothing else writes `sales_loyalty_balances.balance` or lots.

export const entryColumns = columnsOf(loyaltyEntries);

const NOT_ENOUGH = 'There are not enough points';

/** A change to one owner's balance in one wallet. */
export interface ScoreChange {
  walletId: string;
  owner: Owner;
  action: EntryAction;
  /** Signed. */
  points: number;
  via: Via;
  campaignId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  sourceEntryId?: string | null;
  description?: string | null;
  breakdown?: unknown[] | null;
  /** Off for refunds and recalculations: points already spent become debt. */
  preventNegative?: boolean;
  /** Period runs are not the owner spending: a frozen account does not stop them. */
  bypassFreeze?: boolean;
  /** A purchase earning waits the wallet's pending days. */
  purchaseEarn?: boolean;
  /** The lot an expiry takes. */
  lotId?: string | null;
}

/** Refuses a closed account, and a frozen one where its wallet blocks this change. */
const assertOpen = (account: LoyaltyAccount, wallet: Wallet, points: number) => {
  if (account.status === 'closed') {
    throw new ORPCError('CONFLICT', { message: `Loyalty account ${account.number} is closed` });
  }

  if (account.status === 'frozen' && (wallet.frozenBlocks === 'all' || points < 0)) {
    throw new ORPCError('CONFLICT', { message: `Loyalty account ${account.number} is frozen` });
  }
};

interface Move {
  wallet: Wallet;
  account: LoyaltyAccount;
  points: number;
  entryId: string;
  preventNegative: boolean;
  purchaseEarn: boolean;
  /** The earning a refund or recalculation takes back first. */
  sourceEntryId: string | null;
  lotId: string | null;
  /** A correction's new lot keeps the dates of the earning it corrects. */
  lotDatesFrom: Date | null;
}

/** Moves the balance under its lock and keeps its lots in step; the entry is the caller's. */
export const moveBalance = async (tx: Tx, orgId: string, move: Move) => {
  const { wallet, account, points } = move;
  const ref: BalanceRef = { orgId, accountId: account.id, walletId: wallet.id };
  const row = await lockBalance(tx, orgId, account.id, wallet.id);
  const now = new Date();
  const datesFrom = move.lotDatesFrom ?? now;
  const expiresAt = lotExpiry(wallet, datesFrom);
  const held = move.purchaseEarn && points > 0 ? pendingUntil(wallet, datesFrom) : null;

  // A hold that has run out by now is not one.
  if (held && held > now) {
    await tx
      .update(loyaltyBalances)
      .set({ pending: sql`${loyaltyBalances.pending} + ${points}` })
      .where(eq(loyaltyBalances.id, row.id));
    await addLot(tx, ref, {
      amount: points,
      pending: true,
      availableAt: held,
      expiresAt,
      entryId: move.entryId,
    });

    return { previous: row.balance, next: row.balance, pending: true };
  }

  // Taking back an earning starts with whatever of it is still pending.
  const takenPending =
    points < 0 && move.sourceEntryId
      ? await takeLots(tx, ref, -points, 'pending', { entryId: move.sourceEntryId }, true)
      : 0;

  const spendable = roundPoints(points + takenPending);
  const previous = row.balance;
  const next = roundPoints(previous + spendable);

  if (move.preventNegative && spendable < 0 && next < 0) {
    throw new ORPCError('CONFLICT', { message: NOT_ENOUGH });
  }

  await tx
    .update(loyaltyBalances)
    .set({ balance: next, pending: roundPoints(row.pending - takenPending) })
    .where(eq(loyaltyBalances.id, row.id));

  // Lots back only the positive part of a balance; debt is backed by none.
  const backed = roundPoints(Math.max(0, next) - Math.max(0, previous));

  if (backed > 0) {
    await addLot(tx, ref, {
      amount: backed,
      pending: false,
      availableAt: now,
      expiresAt,
      entryId: move.entryId,
    });
  } else if (backed < 0) {
    await takeLots(tx, ref, -backed, 'available', {
      lotId: move.lotId,
      entryId: move.sourceEntryId,
    });
  }

  return { previous, next, pending: false };
};

/** The wallet and the owner's account a change writes to, refusing what may not change. */
export const accountForChange = async (
  tx: Tx,
  orgId: string,
  change: Pick<ScoreChange, 'walletId' | 'owner' | 'points' | 'bypassFreeze' | 'preventNegative'>,
) => {
  const wallet = await activeWallet(tx, change.walletId);

  if (wallet.ownerType !== change.owner.ownerType) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Wallet "${wallet.name}" holds ${wallet.ownerType} balances, not ${change.owner.ownerType}`,
    });
  }

  // No account is opened just to fail a subtraction.
  if (
    change.points < 0 &&
    change.preventNegative !== false &&
    !(await ownerAccount(tx, change.owner))
  ) {
    throw new ORPCError('CONFLICT', { message: NOT_ENOUGH });
  }

  const account = await ensureAccount(tx, orgId, change.owner);

  if (!change.bypassFreeze) assertOpen(account, wallet, change.points);

  return { wallet, account };
};

/**
 * Writes one ledger entry and moves the balance by it. Call it in the organisation's
 * transaction; the events it publishes commit with it.
 */
export const applyScoreChange = async (tx: Tx, orgId: string, change: ScoreChange) => {
  const points = roundPoints(change.points);

  if (!points) throw new ORPCError('BAD_REQUEST', { message: 'Points must not be zero' });

  const { wallet, account } = await accountForChange(tx, orgId, { ...change, points });
  const entryId = randomUUID();

  const moved = await moveBalance(tx, orgId, {
    wallet,
    account,
    points,
    entryId,
    preventNegative: change.preventNegative ?? true,
    purchaseEarn: change.purchaseEarn ?? false,
    sourceEntryId: change.sourceEntryId ?? null,
    lotId: change.lotId ?? null,
    lotDatesFrom: null,
  });

  const [entry] = await tx
    .insert(loyaltyEntries)
    .values({
      id: entryId,
      orgId,
      accountId: account.id,
      walletId: wallet.id,
      ...change.owner,
      action: change.action,
      points,
      balanceBefore: moved.previous,
      campaignId: change.campaignId ?? null,
      targetType: change.targetType ?? null,
      targetId: change.targetId ?? null,
      sourceEntryId: change.sourceEntryId ?? null,
      description: change.description ?? null,
      breakdown: change.breakdown ?? null,
      ...viaColumns(change.via),
      // Periods are cut on the API's clock, so entries are stamped with it too.
      createdAt: new Date(),
    })
    .returning(entryColumns);

  if (!entry) throw new Error('The loyalty entry was not written');

  await publishPoints(tx, account, {
    entryId,
    action: change.action,
    walletId: wallet.id,
    walletName: wallet.name,
    change: roundPoints(moved.next - moved.previous),
    points,
    previous: moved.previous,
    next: moved.next,
    createdBy: change.via.createdBy,
    agentKeyId: change.via.agentKeyId,
    targetType: entry.targetType,
    targetId: entry.targetId,
    assignment: change.via.viaType === 'assignment' ? change.via.viaName : null,
  });

  return { entry, account, previous: moved.previous, next: moved.next, pending: moved.pending };
};
