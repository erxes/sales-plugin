import { config } from '#/config.ts';
import type { TIER_MEASURES } from '#/db/schema/loyalty.ts';
import { unitOf } from '#/modules/pricing/rules.ts';
import type { Reached, TierWindow, WindowSettings } from './window.ts';

// Why requalifying gave an owner their tier, as its tier log keeps it (`viaName`):
// "Spent 5,200,000 in the last 12 months", "Made 3 purchases in 2026".

type Measure = (typeof TIER_MEASURES)[number];

const grouped = (value: number, digits: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(value);

const dayOf = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

const yearOf = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(date);

/** The measure in words; money in whole units of the purchases' currency. */
const amountOf = (measure: Measure, value: number, currency: string | null) => {
  switch (measure) {
    case 'spent': {
      const unit = currency ? unitOf(currency) : 1;

      return `Spent ${grouped(value / unit, Math.log10(unit))}`;
    }

    case 'earned':
      return `Earned ${grouped(value, 4)} points`;
    case 'purchases':
      return `Made ${value} ${value === 1 ? 'purchase' : 'purchases'}`;
  }
};

/** The window in words: the year that counted, the last months, or the day counting began. */
const whenOf = (
  settings: WindowSettings,
  window: TierWindow,
  reached: Reached,
  timeZone: string,
) => {
  const counted =
    window.previous && reached.previous > reached.current ? window.previous : window.current;

  if (settings.tierWindow === 'calendar_year' && counted.from) {
    return `in ${yearOf(counted.from, timeZone)}`;
  }

  const since =
    settings.tierCountsFrom && counted.from?.getTime() === settings.tierCountsFrom.getTime();

  if (settings.tierWindow === 'rolling' && !since) {
    return `in the last ${settings.tierWindowMonths ?? 12} months`;
  }

  return counted.from ? `since ${dayOf(counted.from, timeZone)}` : 'in total';
};

export const reasonOf = (
  settings: WindowSettings & { tierMeasure: Measure },
  window: TierWindow,
  reached: Reached,
  value: number,
  timeZone = config.timeZone,
) =>
  `${amountOf(settings.tierMeasure, value, reached.currency)} ${whenOf(settings, window, reached, timeZone)}`;
