import type { ActiveWindow, pricingPlans, SCHEDULE_MOMENTS } from '#/db/schema/pricing.ts';

// A plan's schedule: windows on the organisation's wall clock, any of which holds, ends
// exclusive. A window belongs to the day it starts on, so its days and closed dates are read
// there: Friday 22:00–02:00 still holds at 01:00 on Saturday.

type Plan = typeof pricingPlans.$inferSelect;

type Schedule = Pick<Plan, 'activeWindows' | 'closedDates'>;

type ScheduleMoment = (typeof SCHEDULE_MOMENTS)[number];

export type MatchedMoment = 'checkout' | 'orderCreated';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** A schedule repeats at least yearly, so a year and a little covers every start. */
const LOOKAHEAD_DAYS = 400;

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

type CalendarDay = { date: string; weekDay: number; monthDay: number };

/** A day and a minute of it, as a clock on the wall shows them. */
type WallClock = CalendarDay & { minute: number };

const pad = (value: number) => String(value).padStart(2, '0');

/** A UTC instant read on UTC fields is a plain calendar, free of any zone. */
const calendarDay = (utc: Date): CalendarDay => ({
  date: `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`,
  weekDay: utc.getUTCDay(),
  monthDay: utc.getUTCDate(),
});

const dayOf = (date: string) => calendarDay(new Date(Date.parse(`${date}T00:00:00Z`)));

const addDays = (day: CalendarDay, days: number) =>
  calendarDay(new Date(Date.parse(`${day.date}T00:00:00Z`) + days * DAY_MS));

/** The wall clock in `timeZone` at a moment. */
const wallClock = (at: Date, timeZone: string): WallClock => {
  const parts = new Map(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );

  return {
    date: `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`,
    weekDay: WEEKDAYS[parts.get('weekday') ?? 'Sun'] ?? 0,
    monthDay: Number(parts.get('day')),
    minute: Number(parts.get('hour')) * 60 + Number(parts.get('minute')),
  };
};

const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** `YYYY-MM-DDTHH:mm` as a wall clock; null when it is no time. */
const wallClockFromLocal = (local: string): WallClock | null => {
  const match = LOCAL_TIME.exec(local);

  if (!match) return null;

  const [year = 0, month = 0, day = 0, hour = 0, minute = 0] = match.slice(1).map(Number);

  const utc = new Date(Date.UTC(year, month - 1, day));

  if (utc.getUTCMonth() !== month - 1 || hour > 23 || minute > 59) return null;

  return { ...calendarDay(utc), minute: hour * 60 + minute };
};

const toMinutes = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return hours * 60 + minutes;
};

const startsOn = (window: ActiveWindow, day: CalendarDay, closed: Set<string>) => {
  if (closed.has(day.date)) return false;

  switch (window.type) {
    case 'daily':
      return true;
    case 'weekly':
      return window.weekDays.includes(day.weekDay);
    case 'monthly':
      return window.monthDays.includes(day.monthDay);
    case 'yearly': {
      const monthDay = day.date.slice(5);
      const from = window.fromMonthDay;
      const to = window.toMonthDay;

      return from <= to ? monthDay >= from && monthDay <= to : monthDay >= from || monthDay <= to;
    }
  }
};

/** The window the schedule is in on a wall clock, or null. */
const windowOnClock = (schedule: Schedule, today: WallClock): ActiveWindow | null => {
  const closed = new Set(schedule.closedDates);
  const yesterday = addDays(today, -1);

  for (const window of schedule.activeWindows) {
    const start = toMinutes(window.startTime);
    const end = toMinutes(window.endTime);

    if (start < end) {
      if (today.minute >= start && today.minute < end && startsOn(window, today, closed)) {
        return window;
      }
    } else if (
      (today.minute >= start && startsOn(window, today, closed)) ||
      (today.minute < end && startsOn(window, yesterday, closed))
    ) {
      return window;
    }
  }

  return null;
};

/**
 * Which of a purchase's moments the schedule holds at, by the plan's choice, or null. Without
 * an order start the purchase is new, so it started at checkout.
 */
const matchMoment = <T>(
  scheduleMoment: ScheduleMoment,
  moments: { checkout: T; orderCreated?: T | undefined },
  holdsAt: (moment: T) => boolean,
): MatchedMoment | null => {
  const orderCreated = moments.orderCreated ?? moments.checkout;

  switch (scheduleMoment) {
    case 'orderCreated':
      return holdsAt(orderCreated) ? 'orderCreated' : null;
    case 'either':
      if (holdsAt(moments.checkout)) return 'checkout';

      return holdsAt(orderCreated) ? 'orderCreated' : null;
    case 'checkout':
      return holdsAt(moments.checkout) ? 'checkout' : null;
  }
};

export type Moments = { checkout: Date; orderCreated?: Date | undefined };

/** The moment that matched and the window it fell in; null when the schedule does not hold. */
export const scheduleMatch = (
  plan: Schedule & Pick<Plan, 'scheduleMoment'>,
  moments: Moments,
  timeZone: string,
) => {
  const windowAt = (at: Date) => windowOnClock(plan, wallClock(at, timeZone));
  const moment = matchMoment(plan.scheduleMoment, moments, (at) => Boolean(windowAt(at)));

  if (!moment) return null;

  const window = windowAt(
    moment === 'orderCreated' ? (moments.orderCreated ?? moments.checkout) : moments.checkout,
  );

  return window ? { moment, window } : null;
};

/** How far the zone's wall clock is ahead of UTC at a moment. */
const zoneOffset = (at: Date, timeZone: string) => {
  const clock = wallClock(at, timeZone);
  const wall = Date.parse(`${clock.date}T00:00:00Z`) + clock.minute * MINUTE_MS;

  return wall - (at.getTime() - (at.getTime() % MINUTE_MS));
};

/** The real moment a wall-clock minute of a day falls on in the zone. */
const instantOf = (date: string, minute: number, timeZone: string) => {
  const wall = Date.parse(`${date}T00:00:00Z`) + minute * MINUTE_MS;
  const guess = wall - zoneOffset(new Date(wall), timeZone);

  return new Date(wall - zoneOffset(new Date(guess), timeZone));
};

/**
 * The moment a wall-clock time `YYYY-MM-DDTHH:mm` is in the zone, as a member types one to try a
 * schedule on the organisation's clock; null when it is no time.
 */
export const momentFromLocal = (local: string, timeZone: string) => {
  const clock = wallClockFromLocal(local);

  return clock ? instantOf(clock.date, clock.minute, timeZone) : null;
};

const spanOf = (window: ActiveWindow, day: CalendarDay, timeZone: string) => {
  const start = toMinutes(window.startTime);
  const end = toMinutes(window.endTime);

  return {
    startsAt: instantOf(day.date, start, timeZone),
    endsAt: instantOf(end <= start ? addDays(day, 1).date : day.date, end, timeZone),
  };
};

/**
 * Around a moment: the window it is in and when that closes, the next start, and the last
 * window that closed earlier the same day.
 */
export const scheduleTimes = (schedule: Schedule, at: Date, timeZone: string) => {
  const closed = new Set(schedule.closedDates);
  const today = dayOf(wallClock(at, timeZone).date);
  const dayStart = instantOf(today.date, 0, timeZone);
  let current: { window: ActiveWindow; endsAt: Date } | null = null;
  let endedAt: Date | null = null;

  for (const day of [addDays(today, -1), today]) {
    for (const window of schedule.activeWindows.filter((each) => startsOn(each, day, closed))) {
      const { startsAt, endsAt } = spanOf(window, day, timeZone);

      if (startsAt <= at && at < endsAt) {
        if (!current || endsAt > current.endsAt) current = { window, endsAt };
      } else if (endsAt <= at && endsAt >= dayStart && (!endedAt || endsAt > endedAt)) {
        endedAt = endsAt;
      }
    }
  }

  let startsAt: Date | null = null;

  for (let offset = 0; offset <= LOOKAHEAD_DAYS && !startsAt; offset++) {
    const day = addDays(today, offset);

    for (const window of schedule.activeWindows.filter((each) => startsOn(each, day, closed))) {
      const start = spanOf(window, day, timeZone).startsAt;

      if (start > at && (!startsAt || start < startsAt)) startsAt = start;
    }
  }

  return { current, startsAt, endedAt };
};
