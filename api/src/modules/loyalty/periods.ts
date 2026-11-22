import { config } from '#/config.ts';
import type { RESET_PERIODS } from '#/db/schema/loyalty.ts';

// Dates a wallet's time settings decide: calendar periods in the organisation's time zone
// (`TIMEZONE`), and when an earning becomes spendable or expires.

export type Period = Exclude<(typeof RESET_PERIODS)[number], 'never'>;

const DAY_MS = 24 * 60 * 60 * 1000;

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

/** Local midnight of the day holding `now`. */
const dayStart = (now: Date, timeZone = config.timeZone) => {
  const { year, month, day } = zonedParts(now, timeZone);

  return localMidnight(year, month - 1, day, timeZone);
};

/** Local midnight of the day after the one holding `now`. */
export const nextDayStart = (now: Date, timeZone = config.timeZone) =>
  dayStart(new Date(dayStart(now, timeZone).getTime() + 1.5 * DAY_MS), timeZone);

/**
 * Local midnight of the same day `months` months before the one holding `now`; past a shorter
 * month's end, its last day (31 March less a month is 28 or 29 February).
 */
export const monthsBefore = (now: Date, months: number, timeZone = config.timeZone) => {
  const { year, month, day } = zonedParts(now, timeZone);
  const first = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));

  return localMidnight(
    first.getUTCFullYear(),
    first.getUTCMonth(),
    Math.min(day, last.getUTCDate()),
    timeZone,
  );
};

/** The start of the period after the one holding `now`: when the next reset is due. */
export const nextPeriodStart = (now: Date, period: Period, timeZone = config.timeZone) => {
  const current = periodStart(now, period, timeZone);
  const days = period === 'monthly' ? 32 : 367;

  return periodStart(new Date(current.getTime() + days * DAY_MS), period, timeZone);
};

export const addMonths = (from: Date, months: number) => {
  const date = new Date(from);

  date.setUTCMonth(date.getUTCMonth() + months);

  return date;
};

interface TimePolicy {
  expiryMode: string;
  expiryMonths: number | null;
  pendingDays: number;
}

/** When points earned at `from` expire on their own: rolling expiry only. */
export const lotExpiry = (wallet: TimePolicy, from: Date) =>
  wallet.expiryMode === 'rolling' && wallet.expiryMonths
    ? addMonths(from, wallet.expiryMonths)
    : null;

/** When a purchase earned at `from` becomes spendable, or null when it does at once. */
export const pendingUntil = (wallet: Pick<TimePolicy, 'pendingDays'>, from: Date) =>
  wallet.pendingDays > 0 ? new Date(from.getTime() + wallet.pendingDays * DAY_MS) : null;

/** Rounds points to the four decimal places the ledger keeps (0.1 + 0.2 → 0.3). */
export const roundPoints = (value: number) =>
  Math.round((value + Number.EPSILON) * 10_000) / 10_000;
