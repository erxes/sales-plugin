import { and, eq, gte, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyAccounts,
  loyaltyBalances,
  loyaltyEntries,
  loyaltyLots,
  loyaltyWallets,
} from '#/db/schema/loyalty.ts';
import { logger } from '#/logger.ts';
import { runInOrg } from '#/orpc.ts';
import { accountColumns, lockBalance } from './accounts.service.ts';
import type { Via } from './events.ts';
import { applyScoreChange } from './ledger.ts';
import { periodStart, roundPoints } from './periods.ts';
import type { Wallet } from './schemas.ts';
import { setAccountTier } from './tiers.ts';
import { walletColumns } from './wallets.service.ts';

/** Accounts one run resets per wallet; a run that reaches it carries on in another batch. */
const RESET_BATCH = 500;

/** A period run acts for the wallet it runs, recorded under the wallet's maker. */
export const walletRunVia = (wallet: Wallet, runId: string | null): Via => ({
  createdBy: wallet.createdBy,
  viaType: 'period_run',
  viaId: wallet.id,
  viaName: wallet.name,
  runId,
});

/** What a reset gives to and takes from accounts; the preview reports it without writing. */
export interface ResetImpact {
  accounts: number;
  pointsCleared: number;
  pointsKept: number;
  tierChanges: { from: string | null; to: string | null; accounts: number }[];
}

/** The tier a reset leaves: undefined keeps each account's own. */
const tierAfterReset = (wallet: Wallet) => {
  if (wallet.resetTierTo === 'none') return null;

  if (wallet.resetTierTo === 'keep') return undefined;

  return (
    wallet.tiers.filter((tier) => !tier.deprecated).toSorted((a, b) => a.order - b.order)[0]?.key ??
    null
  );
};

const sumOf = (rows: { total: string | null }[]) => roundPoints(Number(rows[0]?.total ?? 0));

/**
 * What one account's reset does. A calendar reset keeps what moved since the period began,
 * pending earnings left out, so a late run never clears the new period; points earned before
 * it and still held back expire with it.
 */
const planReset = async (
  tx: Tx,
  orgId: string,
  wallet: Wallet,
  accountId: string,
  boundary: Date,
) => {
  const balance = await lockBalance(tx, orgId, accountId, wallet.id);
  const calendar = wallet.expiryMode === 'calendar';
  const of = and(eq(loyaltyEntries.accountId, accountId), eq(loyaltyEntries.walletId, wallet.id));
  const lotsOf = and(eq(loyaltyLots.accountId, accountId), eq(loyaltyLots.walletId, wallet.id));

  const moved = calendar
    ? sumOf(
        await tx
          .select({ total: sql<string>`sum(${loyaltyEntries.points})` })
          .from(loyaltyEntries)
          .where(
            and(of, gte(loyaltyEntries.createdAt, boundary), ne(loyaltyEntries.action, 'reset')),
          ),
      )
    : 0;

  const pending = calendar
    ? await tx
        .select({
          id: loyaltyLots.id,
          remaining: loyaltyLots.remaining,
          entryId: loyaltyLots.entryId,
          createdAt: loyaltyLots.createdAt,
        })
        .from(loyaltyLots)
        .where(and(lotsOf, eq(loyaltyLots.status, 'pending'), sql`${loyaltyLots.remaining} > 0`))
    : [];

  const stillPendingNew = pending
    .filter((lot) => lot.createdAt >= boundary)
    .reduce((sum, lot) => sum + lot.remaining, 0);

  const kept = calendar ? Math.max(0, roundPoints(moved - stillPendingNew)) : balance.balance;
  const tier = tierAfterReset(wallet);
  // A tier won after the period began belongs to the new period.
  const tierIsOld = !balance.tierSince || balance.tierSince < boundary;

  return {
    balance,
    kept,
    oldPending: pending.filter((lot) => lot.createdAt < boundary),
    tier: tier !== undefined && tierIsOld && tier !== balance.tier ? tier : undefined,
  };
};

type Plan = Awaited<ReturnType<typeof planReset>>;

/** Writes one account's reset through the ledger and the tier's single write path. */
const applyReset = async (
  tx: Tx,
  orgId: string,
  wallet: Wallet,
  accountId: string,
  plan: Plan,
  boundary: Date,
  runId: string | null,
) => {
  const via = walletRunVia(wallet, runId);

  const [account] = await tx
    .select(accountColumns)
    .from(loyaltyAccounts)
    .where(eq(loyaltyAccounts.id, accountId));

  if (!account) return;

  const owner = { ownerType: account.ownerType, ownerId: account.ownerId };
  const common = { walletId: wallet.id, owner, via, bypassFreeze: true, preventNegative: false };

  // Taken from the earning's pending lot: the balance is not touched.
  await plan.oldPending.reduce<Promise<unknown>>(
    (done, lot) =>
      done.then(() =>
        lot.entryId
          ? applyScoreChange(tx, orgId, {
              ...common,
              action: 'expire',
              points: -lot.remaining,
              sourceEntryId: lot.entryId,
              description: 'Period reset: held-back points of the old period',
            })
          : undefined,
      ),
    Promise.resolve(),
  );

  const clear = roundPoints(plan.kept - plan.balance.balance);

  if (wallet.expiryMode === 'calendar' && clear) {
    await applyScoreChange(tx, orgId, {
      ...common,
      action: 'reset',
      points: clear,
      description: 'Period reset',
    });
  }

  if (plan.tier !== undefined) {
    await setAccountTier(tx, orgId, { account, wallet, tier: plan.tier, via, notify: false });
  }

  await tx
    .update(loyaltyBalances)
    .set({ resetAt: boundary })
    .where(eq(loyaltyBalances.id, plan.balance.id));
};

/** Balances of the wallet not yet reset for the period starting at `boundary`. */
const dueBalances = (tx: Tx, wallet: Wallet, boundary: Date, limit: number) =>
  tx
    .select({ accountId: loyaltyBalances.accountId })
    .from(loyaltyBalances)
    .innerJoin(loyaltyAccounts, eq(loyaltyAccounts.id, loyaltyBalances.accountId))
    .where(
      and(
        eq(loyaltyBalances.walletId, wallet.id),
        ne(loyaltyAccounts.status, 'closed'),
        or(isNull(loyaltyBalances.resetAt), lt(loyaltyBalances.resetAt, boundary)),
      ),
    )
    .orderBy(loyaltyBalances.accountId)
    .limit(limit);

const addImpact = (impact: ResetImpact, plan: Plan) => {
  impact.accounts += 1;
  impact.pointsKept = roundPoints(impact.pointsKept + plan.kept);
  impact.pointsCleared = roundPoints(
    impact.pointsCleared +
      Math.max(0, plan.balance.balance - plan.kept) +
      plan.oldPending.reduce((sum, lot) => sum + lot.remaining, 0),
  );

  if (plan.tier === undefined) return;

  const from = plan.balance.tier;
  const change = impact.tierChanges.find((item) => item.from === from && item.to === plan.tier);

  if (change) change.accounts += 1;
  else impact.tierChanges.push({ from, to: plan.tier, accounts: 1 });
};

const emptyImpact = (): ResetImpact => ({
  accounts: 0,
  pointsCleared: 0,
  pointsKept: 0,
  tierChanges: [],
});

/** What resetting the wallet at `boundary` would do to its first `limit` accounts; writes nothing. */
export const previewReset = async (
  tx: Tx,
  orgId: string,
  wallet: Wallet,
  boundary: Date,
  limit: number,
) => {
  const impact = emptyImpact();
  const due = await dueBalances(tx, wallet, boundary, limit);

  await due.reduce<Promise<unknown>>(
    (done, { accountId }) =>
      done.then(async () =>
        addImpact(impact, await planReset(tx, orgId, wallet, accountId, boundary)),
      ),
    Promise.resolve(),
  );

  return impact;
};

/**
 * Resets a batch of the wallet's accounts, each in its own transaction: one that fails stays
 * unmarked and is tried again next run.
 */
const resetBatch = async (orgId: string, wallet: Wallet, boundary: Date, runId: string | null) => {
  const due = await runInOrg(orgId, (tx) => dueBalances(tx, wallet, boundary, RESET_BATCH));
  const counts = { reset: 0, failed: 0 };

  await due.reduce<Promise<unknown>>(
    (done, { accountId }) =>
      done.then(() =>
        runInOrg(orgId, async (tx) =>
          applyReset(
            tx,
            orgId,
            wallet,
            accountId,
            await planReset(tx, orgId, wallet, accountId, boundary),
            boundary,
            runId,
          ),
        ).then(
          () => (counts.reset += 1),
          (error: unknown) => {
            counts.failed += 1;
            logger.error(
              { err: error, orgId, walletId: wallet.id, accountId },
              'loyalty reset failed',
            );
          },
        ),
      ),
    Promise.resolve(),
  );

  return { ...counts, more: due.length >= RESET_BATCH && counts.failed < due.length };
};

/** One wallet's batch; with every account through, the wallet is done for the period. */
const resetWallet = async (orgId: string, wallet: Wallet, now: Date, runId: string | null) => {
  const boundary = dueBoundary(wallet, now);

  if (!boundary) return { reset: 0, failed: 0, more: false };

  const batch = await resetBatch(orgId, wallet, boundary, runId);

  if (!batch.more && !batch.failed) {
    await runInOrg(orgId, (tx) =>
      tx
        .update(loyaltyWallets)
        .set({ resetLastBoundary: boundary })
        .where(eq(loyaltyWallets.id, wallet.id)),
    );
  }

  return batch;
};

/** Resets every active wallet whose period began; says whether accounts are left for another batch. */
export const resetDueWallets = async (orgId: string, now: Date, runId: string | null) => {
  const wallets = await runInOrg(orgId, (tx) =>
    tx
      .select(walletColumns)
      .from(loyaltyWallets)
      .where(and(isNull(loyaltyWallets.archivedAt), ne(loyaltyWallets.resetPeriod, 'never'))),
  );

  const result = { reset: 0, failed: 0, more: false };

  await wallets.reduce<Promise<unknown>>(
    (done, wallet) =>
      done.then(async () => {
        const batch = await resetWallet(orgId, wallet, now, runId);

        result.reset += batch.reset;
        result.failed += batch.failed;
        result.more ||= batch.more;

        return batch;
      }),
    Promise.resolve(),
  );

  return result;
};

/** The period start the wallet still has to reset for at `now`, or null. */
export const dueBoundary = (wallet: Wallet, now: Date) => {
  if (wallet.resetPeriod === 'never' || wallet.archivedAt) return null;

  const boundary = periodStart(now, wallet.resetPeriod);

  // Already done, or a period that began before the reset was turned on.
  if (wallet.resetLastBoundary && wallet.resetLastBoundary >= boundary) return null;

  if (wallet.resetSince && wallet.resetSince >= boundary) return null;

  return boundary;
};
