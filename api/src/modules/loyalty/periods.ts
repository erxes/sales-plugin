import { config } from '#/config.ts';

// Dates vouchers count by: calendar periods in the deployment's time zone (`TIMEZONE`), and
// months added to a date; and points rounded as an earning table counts them.

export type Period = 'monthly' | 'yearly';

const zonedParts = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);

  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
};

/** How far the zone's wall clock is ahead of UTC at `date`, in ms. */
const zoneOffset = (date: Date, timeZone: string) => {
  const { year, month, day, hour, minute, second } = zonedParts(date, timeZone);

  return (
    Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(date.getTime() / 1000) * 1000
  );
};

/** Midnight in the zone at the start of a calendar day (`monthIndex` from 0). */
const localMidnight = (year: number, monthIndex: number, day: number, timeZone: string) => {
  const wall = Date.UTC(year, monthIndex, day);
  const guess = new Date(wall - zoneOffset(new Date(wall), timeZone));

  return new Date(wall - zoneOffset(guess, timeZone));
};

/** The start of the period holding `now`: the 1st of the month or January 1st, local midnight. */
export const periodStart = (now: Date, period: Period, timeZone = config.timeZone) => {
  const { year, month } = zonedParts(now, timeZone);

  return localMidnight(year, period === 'monthly' ? month - 1 : 0, 1, timeZone);
};

export const addMonths = (from: Date, months: number) => {
  const date = new Date(from);

  date.setUTCMonth(date.getUTCMonth() + months);

  return date;
};

/** Rounds points to four decimal places, as an earning table counts them (0.1 + 0.2 → 0.3). */
export const roundPoints = (value: number) =>
  Math.round((value + Number.EPSILON) * 10_000) / 10_000;
