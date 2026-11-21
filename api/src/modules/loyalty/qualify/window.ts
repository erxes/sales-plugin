import { config } from '#/config.ts';
import { monthsBefore, periodStart } from '../periods.ts';
import type { QualifySettings } from '../schemas.ts';

// The window a wallet's measure counts over, in the organisation's time zone (`TIMEZONE`) as
// its periods are:
// - lifetime: every purchase;
// - rolling: the last `tierWindowMonths` months, in whole days: a purchase counts until the
//   same date that many months on, and drops out at that day's local midnight;
// - calendar year: this year or the last, whichever gave more, so a tier earned in a year
//   lasts through the next (the airline and retail rule).
// `tierCountsFrom` bounds each: nothing before it counts.

/** From `from` (inclusive) to `to` (exclusive); null leaves that side open. */
export interface Span {
  from: Date | null;
  to: Date | null;
}

export interface TierWindow {
  /** What counts now; for a calendar year, this year so far. */
  current: Span;
  /** Last calendar year, which counts when it gave more; null for the other windows. */
  previous: Span | null;
}

export type WindowSettings = Pick<
  QualifySettings,
  'tierWindow' | 'tierWindowMonths' | 'tierCountsFrom'
>;

const DAY_MS = 24 * 60 * 60 * 1000;

const later = (date: Date, countsFrom: Date | null) =>
  countsFrom && countsFrom > date ? countsFrom : date;

/** Where counting starts now. */
const startOf = (settings: WindowSettings, now: Date, timeZone: string) => {
  switch (settings.tierWindow) {
    case 'lifetime':
      return settings.tierCountsFrom;
    case 'rolling':
      return later(
        monthsBefore(now, settings.tierWindowMonths ?? 12, timeZone),
        settings.tierCountsFrom,
      );
    case 'calendar_year':
      return later(periodStart(now, 'yearly', timeZone), settings.tierCountsFrom);
  }
};

/** Last year, bounded by `tierCountsFrom`; none when counting starts this year. */
const lastYear = (settings: WindowSettings, now: Date, timeZone: string): Span | null => {
  const to = periodStart(now, 'yearly', timeZone);

  const from = later(
    periodStart(new Date(to.getTime() - DAY_MS), 'yearly', timeZone),
    settings.tierCountsFrom,
  );

  return from < to ? { from, to } : null;
};

export const tierWindow = (
  settings: WindowSettings,
  now = new Date(),
  timeZone = config.timeZone,
): TierWindow => ({
  current: { from: startOf(settings, now, timeZone), to: null },
  previous: settings.tierWindow === 'calendar_year' ? lastYear(settings, now, timeZone) : null,
});

/** One span covering every purchase the window looks at. */
export const widest = (window: TierWindow): Span => ({
  from: (window.previous ?? window.current).from,
  to: null,
});

/** What one owner reached: this window's measure, last year's, and the currency it was in. */
export interface Reached {
  current: number;
  previous: number;
  currency: string | null;
}

export const NOTHING: Reached = { current: 0, previous: 0, currency: null };

/** What the tier follows: this window's, or last year's when it gave more. */
export const valueOf = (reached: Reached) => Math.max(reached.current, reached.previous);
