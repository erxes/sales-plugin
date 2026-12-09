// Paying with points: a pipeline's or POS's payment type with a programme pays from that core
// programme. Its key is `loyalty_<programId>`, so a payment on a deal or an order names its
// programme whatever the rows say later. The schemas the POS hub shares read these keys, so this
// file asks core nothing (`paymentRows.ts` checks the rows against core's programmes).

const PREFIX = 'loyalty_';

export const programPaymentType = (programId: string) => `${PREFIX}${programId}`;

/** The programme a payment's type pays from; null: it pays with money. */
export const paymentProgram = (type: string) =>
  type.startsWith(PREFIX) ? type.slice(PREFIX.length) || null : null;

/** Money paid from each programme, by the payments' own types. */
export const programAmounts = (payments: Iterable<readonly [string, number]>) => {
  const sums = new Map<string, number>();

  for (const [type, amount] of payments) {
    const programId = paymentProgram(type);

    if (programId) sums.set(programId, (sums.get(programId) ?? 0) + amount);
  }

  return sums;
};

/** Money paid with points, from any programme. */
export const pointsPaid = (payments: Iterable<readonly [string, number]>) =>
  [...programAmounts(payments).values()].reduce((sum, amount) => sum + amount, 0);
