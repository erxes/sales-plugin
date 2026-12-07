import { ORPCError } from '@orpc/server';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import type { PaymentType } from '#/db/schema/pipelines.ts';
import { liveWallet, type Wallet } from '../wallets.ts';

// Paying with points: a pipeline's or POS's payment type with a wallet pays from that core
// wallet, under its spend rules. Its key is `loyalty_<walletId>`, so a payment on a deal or an
// order names its wallet whatever the rows say later.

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

/**
 * The payment types a pipeline or POS saves. A wallet's row takes the wallet's key, and its
 * name when untitled; a wallet listed twice keeps its first row. Each wallet is one core lists
 * for sales (`wallets`), live, holding the points of the owners its sales have (`ownerTypes`).
 */
export const walletPaymentRows = (
  wallets: Wallet[],
  rows: PaymentType[],
  ownerTypes: readonly OwnerType[],
): PaymentType[] => {
  const seen = new Set<string>();

  return rows.flatMap((row) => {
    if (!row.walletId) return [row];

    const wallet = liveWallet(wallets, row.walletId);

    if (!ownerTypes.includes(wallet.ownerType)) {
      throw new ORPCError('BAD_REQUEST', {
        message: `"${wallet.name}" holds ${wallet.ownerType} points; these sales pay with ${ownerTypes.join(' or ')} points`,
      });
    }

    if (seen.has(wallet.id)) return [];

    seen.add(wallet.id);

    return [{ ...row, type: walletPaymentType(wallet.id), title: row.title || wallet.name }];
  });
};
