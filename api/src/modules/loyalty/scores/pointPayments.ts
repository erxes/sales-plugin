// Paying with points: a pipeline's or POS's payment type with a wallet pays from that core
// wallet, under its spend rules. Its key is `loyalty_<walletId>`, so a payment on a deal or an
// order names its wallet whatever the rows say later. The schemas the POS hub shares read these
// keys, so this file asks core nothing (`paymentRows.ts` checks the rows against core's wallets).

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
