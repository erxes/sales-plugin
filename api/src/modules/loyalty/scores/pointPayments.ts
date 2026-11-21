import { ORPCError } from '@orpc/server';
import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyWallets, type OWNER_TYPES } from '#/db/schema/loyalty.ts';
import type { PaymentType } from '#/db/schema/pipelines.ts';

// Paying with points: a pipeline's or POS's payment type with a wallet pays from that wallet,
// under the wallet's spending rules. Its key is `loyalty_<walletId>`, so a payment on a deal or
// an order names its wallet whatever the rows say later.

const PREFIX = 'loyalty_';

export const walletPaymentType = (walletId: string) => `${PREFIX}${walletId}`;

/** The wallet a payment's type pays from; null: it pays with money. */
export const paymentWallet = (type: string) =>
  type.startsWith(PREFIX) ? type.slice(PREFIX.length) || null : null;

/** Money paid from each wallet, by the payments' own types. */
export const walletAmounts = (payments: Iterable<readonly [string, number]>) => {
  const sums = new Map<string, number>();

  for (const [type, amount] of payments) {
    const walletId = paymentWallet(type);

    if (walletId) sums.set(walletId, (sums.get(walletId) ?? 0) + amount);
  }

  return sums;
};

/** Money paid with points, from any wallet. */
export const pointsPaid = (payments: Iterable<readonly [string, number]>) =>
  [...walletAmounts(payments).values()].reduce((sum, amount) => sum + amount, 0);

/** The wallets a pipeline's or POS's payment types pay from. */
const typeWallets = (types: PaymentType[]) =>
  types.flatMap(({ walletId }) => (walletId ? [walletId] : []));

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * The payment types a pipeline or POS saves. A wallet's row takes the wallet's key, and its
 * name when untitled; a wallet listed twice keeps its first row. The wallets are this
 * organisation's, live, and hold the balances of the owners its sales have (`ownerTypes`).
 */
export const walletPaymentRows = async (
  tx: Tx,
  rows: PaymentType[],
  ownerTypes: readonly (typeof OWNER_TYPES)[number][],
): Promise<PaymentType[]> => {
  const ids = [...new Set(typeWallets(rows))];

  const wallets = ids.length
    ? await tx
        .select({
          id: loyaltyWallets.id,
          name: loyaltyWallets.name,
          ownerType: loyaltyWallets.ownerType,
          archivedAt: loyaltyWallets.archivedAt,
        })
        .from(loyaltyWallets)
        .where(inArray(loyaltyWallets.id, ids))
    : [];

  const byId = new Map(wallets.map((wallet) => [wallet.id, wallet]));
  const seen = new Set<string>();

  return rows.flatMap((row) => {
    if (!row.walletId) return [row];

    const wallet = byId.get(row.walletId);

    if (!wallet) throw new ORPCError('NOT_FOUND', { message: 'Loyalty wallet not found' });

    if (wallet.archivedAt) throw refuse(`Loyalty wallet "${wallet.name}" is archived`);

    if (!ownerTypes.includes(wallet.ownerType)) {
      throw refuse(
        `"${wallet.name}" holds ${wallet.ownerType} points; these sales pay with ${ownerTypes.join(' or ')} points`,
      );
    }

    if (seen.has(wallet.id)) return [];

    seen.add(wallet.id);

    return [{ ...row, type: walletPaymentType(wallet.id), title: row.title || wallet.name }];
  });
};
