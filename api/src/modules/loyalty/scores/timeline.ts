import type { TimelineInterval } from './pointLog.ts';

// The periods a points timeline shows, keyed as Postgres' `to_char` keys them where the asker is.

const DAY = 24 * 60 * 60 * 1000;

/** How many periods each interval shows, ending with the current one. */
const TIMELINE_PERIODS: Record<TimelineInterval, number> = { day: 30, week: 26, month: 12 };

const pad = (value: number) => String(value).padStart(2, '0');

/** Today's calendar date where the asker is, as that date's UTC midnight. */
const localToday = (timezone: string, now: Date) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);

  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);

  return Date.UTC(part('year'), part('month') - 1, part('day'));
};

const dayKey = (time: number) => {
  const date = new Date(time);

  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

/** ISO week, as `IYYY-"W"IW`: the week belongs to its Thursday's year. */
const weekKey = (time: number) => {
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  const thursday = time + (3 - weekday) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const week = 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY));

  return `${year}-W${pad(week)}`;
};

const monthKey = (today: number, back: number) => {
  const date = new Date(today);
  const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1));

  return `${month.getUTCFullYear()}-${pad(month.getUTCMonth() + 1)}`;
};

/** The periods a timeline shows, oldest first, ending with the current one. */
export const timelineKeys = (interval: TimelineInterval, timezone: string, now = new Date()) => {
  const today = localToday(timezone, now);
  const count = TIMELINE_PERIODS[interval];

  return Array.from({ length: count }, (_, index) => {
    const back = count - 1 - index;

    switch (interval) {
      case 'day':
        return dayKey(today - back * DAY);
      case 'week':
        return weekKey(today - back * 7 * DAY);
      case 'month':
        return monthKey(today, back);
    }
  });
};
