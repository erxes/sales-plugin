import type { TierBand } from '#/db/schema/scores.ts';

// The tier one purchase's amount sets: deal tier rules, a POS's tier and the automations read
// bands of a programme's tiers. Core keeps the tier; sales only picks it.

export type BandOutcome =
  | { tier: string }
  | { skip: 'outside-dates' | 'no-amount' | 'no-band'; amount?: number };

const isSet = (value: number | null | undefined): value is number =>
  value !== undefined && value !== null && !Number.isNaN(value);

/**
 * The first band holding `amount`, inclusive at both ends, within the dates the rule runs; where
 * two bands meet the higher tier wins, however they were entered. `tiers` are lowest first.
 */
export const tierForPurchase = (
  tiers: { key: string }[],
  rule: { bands: TierBand[]; startDate?: Date | null; endDate?: Date | null },
  amount: number | null,
  now = new Date(),
): BandOutcome => {
  if ((rule.startDate && now < rule.startDate) || (rule.endDate && now > rule.endDate)) {
    return { skip: 'outside-dates' };
  }

  if (amount === null || Number.isNaN(amount)) return { skip: 'no-amount' };

  const rankOf = (key: string) => tiers.findIndex((tier) => tier.key === key);

  const band = rule.bands
    .toSorted((a, b) => rankOf(b.tier) - rankOf(a.tier))
    .find(({ min, max }) => (!isSet(min) || amount >= min) && (!isSet(max) || amount <= max));

  return band ? { tier: band.tier } : { skip: 'no-band', amount };
};
