import { ORPCError } from '@orpc/server';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import type { PaymentType } from '#/db/schema/pipelines.ts';
import { liveWallet, type Wallet } from '../wallets.ts';
import { walletPaymentType } from './pointPayments.ts';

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
