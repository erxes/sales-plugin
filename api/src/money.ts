import { currencyDigits } from '@erxes/core-contract/money';
import type { dealRates } from '#/db/schema/rates.ts';

// Money between currencies, the one way the API and the UI both do it (`@sales/api/money`).

/** A deal's rate for a currency: 1 `currency` is worth `rate` of the deal's. */
type Rate = Pick<typeof dealRates.$inferSelect, 'currency' | 'rate'>;

/**
 * `amount` in `from`'s smallest unit, in `to`'s smallest unit when 1 `from` is worth `rate` of
 * `to`, rounded half away from zero: $12.50 (1250) at 3,450 is ₮43,125.00 (4312500).
 */
export const convertAmount = (amount: number, rate: number, from: string, to: string) => {
  const exact = amount * rate * 10 ** (currencyDigits(to) - currencyDigits(from));
  // To a millionth first, so floating point's 2.4999999999 rounds as the half it stands for.
  const rounded = Math.round(Math.round(Math.abs(exact) * 1e6) / 1e6);

  return exact < 0 && rounded > 0 ? -rounded : rounded;
};

/** `amount` of `currency` in the deal's `base` currency at the deal's `rates`; null without one. */
export const inBase = (amount: number, currency: string, base: string, rates: readonly Rate[]) => {
  if (currency === base) return amount;

  const held = rates.find((rate) => rate.currency === currency);

  return held ? convertAmount(amount, held.rate, currency, base) : null;
};
