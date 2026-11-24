import type { PosCover } from '~/lib/types.ts';

/**
 * A cash-up's sums over its payment types, in the currency's smallest unit: what its orders say
 * was taken, what the cashier counted, and the difference as the till shows it (what the orders
 * say less what was counted: above zero, money is missing).
 */
export const coverTotals = ({ details }: Pick<PosCover, 'details'>) => {
  const expected = details.reduce((sum, detail) => sum + detail.expected, 0);
  const counted = details.reduce((sum, detail) => sum + detail.counted, 0);

  return { expected, counted, difference: expected - counted };
};
