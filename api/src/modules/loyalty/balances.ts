import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyBalances, loyaltyLots, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { roundPoints } from './periods.ts';
import type { Account } from './schemas.ts';
import { tierName } from './wallets.service.ts';

/** Points that expire within this window show as expiring soon. */
const EXPIRING_SOON_DAYS = 30;

/**
 * Each wallet the account holds, in the wallets' order: balance, pending, tier and what
 * expires soon. Selling screens and the account page read balances only through here.
 */
export const accountBalances = async (tx: Tx, accountIds: string[]) => {
  if (!accountIds.length) return [];

  const soon = new Date(Date.now() + EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000);

  const rows = await tx
    .select({
      id: loyaltyBalances.id,
      accountId: loyaltyBalances.accountId,
      walletId: loyaltyBalances.walletId,
      balance: loyaltyBalances.balance,
      pending: loyaltyBalances.pending,
      tier: loyaltyBalances.tier,
      tierSince: loyaltyBalances.tierSince,
      resetAt: loyaltyBalances.resetAt,
      updatedAt: loyaltyBalances.updatedAt,
      walletName: loyaltyWallets.name,
      archivedAt: loyaltyWallets.archivedAt,
      tiers: loyaltyWallets.tiers,
      expiringSoon: sql<string>`(
        select coalesce(sum(${loyaltyLots.remaining}), 0) from ${loyaltyLots}
        where ${and(
          eq(loyaltyLots.accountId, loyaltyBalances.accountId),
          eq(loyaltyLots.walletId, loyaltyBalances.walletId),
          eq(loyaltyLots.status, 'available'),
          gt(loyaltyLots.remaining, 0),
          lte(loyaltyLots.expiresAt, soon),
        )})`,
      expiringAt: sql<Date | null>`(
        select min(${loyaltyLots.expiresAt}) from ${loyaltyLots}
        where ${and(
          eq(loyaltyLots.accountId, loyaltyBalances.accountId),
          eq(loyaltyLots.walletId, loyaltyBalances.walletId),
          eq(loyaltyLots.status, 'available'),
          gt(loyaltyLots.remaining, 0),
          lte(loyaltyLots.expiresAt, soon),
        )})`.mapWith((value: string | null) => (value ? new Date(value) : null)),
    })
    .from(loyaltyBalances)
    .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, loyaltyBalances.walletId))
    .where(inArray(loyaltyBalances.accountId, accountIds))
    .orderBy(sql`${loyaltyWallets.archivedAt} is not null`, loyaltyWallets.createdAt);

  return rows.map(({ tiers, archivedAt, expiringSoon, ...row }) => ({
    ...row,
    archived: archivedAt !== null,
    tierName: tierName({ tiers }, row.tier),
    expiringSoon: roundPoints(Number(expiringSoon)),
  }));
};

/** The account with its balances. */
export const withBalances = async (tx: Tx, account: Account) => ({
  ...account,
  balances: (await accountBalances(tx, [account.id])).map(
    ({ accountId: _accountId, ...balance }) => balance,
  ),
});
