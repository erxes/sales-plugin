import { randomUUID } from 'node:crypto';
import type { ActiveRateQuery, ExchangeRate } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/** Core's exchange rates in memory, per organisation, for `fakeCore`. */
const orgs = new Map<string, ExchangeRate[]>();

const ratesOf = (orgId: string) => {
  let rates = orgs.get(orgId);

  if (!rates) {
    rates = [];
    orgs.set(orgId, rates);
  }

  return rates;
};

/** The organisation's currency in `fakeCore`. */
const ORG_CURRENCY = 'MNT';

/** Organisations whose owner hasn't let sales read rates (`exchange_rates:read`). */
const refused = new Set<string>();

/** Core refuses the organisation's rates to sales, as before its owner approves the scope. */
export const refuseRates = (orgId: string) => refused.add(orgId);

/** Core's `exchangeRates` for one organisation: the rate in force on a day, as core picks it. */
export const fakeExchangeRates = (orgId: string) => ({
  getActiveRate: async ({ date, rateCurrency, mainCurrency = ORG_CURRENCY }: ActiveRateQuery) => {
    if (refused.has(orgId)) {
      throw new ORPCError('FORBIDDEN', { status: 403, message: 'exchange_rates:read not granted' });
    }

    // The organisation's time zone is UTC in `fakeCore`.
    const day = date.slice(0, 10);

    const inForce = ratesOf(orgId)
      .filter(
        (rate) =>
          rate.rateCurrency === rateCurrency &&
          rate.mainCurrency === mainCurrency &&
          rate.date <= day,
      )
      .toSorted((a, b) => b.date.localeCompare(a.date));

    return inForce[0] ?? null;
  },
});

/** Today in `fakeCore`'s organisations, `YYYY-MM-DD`. */
export const today = () => new Date().toISOString().slice(0, 10);

/**
 * Puts a rate in core, as a member entering it in Settings › Exchange rates would: from `date`
 * (long ago unless given), 1 `rateCurrency` is worth `rate` of `mainCurrency` (MNT unless given).
 */
export const addRate = (
  orgId: string,
  rateCurrency: string,
  rate: number,
  {
    date = '2000-01-01',
    mainCurrency = ORG_CURRENCY,
  }: { date?: string; mainCurrency?: string } = {},
) => {
  const now = new Date().toISOString();

  ratesOf(orgId).push({
    id: randomUUID(),
    date,
    mainCurrency,
    rateCurrency,
    rate,
    createdAt: now,
    updatedAt: now,
  });
};
