import type { Outputs } from '@sales/pos-server';

// Words a cashier reads for why a line is or is not discounted by a scheduled pricing plan, as the
// old till said them.

export type PricingReason = NonNullable<
  Outputs['orders']['detail']['items'][number]['discounts'][number]['reasons']
>[number];

type PricingWindow = NonNullable<PricingReason['window']>;

export type ScheduleStatus = Outputs['pricing']['schedule'][number];

const WEEKDAYS = ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Fifteen minutes or less left is worth a warning. */
const ENDING_SOON_MINUTES = 15;

const monthDay = (value: string) => `${Number(value.slice(0, 2))}/${Number(value.slice(3))}`;

const pad = (value: number) => String(value).padStart(2, '0');

const formatWindow = (window: PricingWindow | null) => {
  if (!window) return '';

  const time =
    window.startTime === '00:00' && window.endTime === '24:00'
      ? 'Бүтэн өдөр'
      : `${window.startTime}–${window.endTime}`;

  switch (window.type) {
    case 'weekly':
      return `${WEEK_ORDER.filter((day) => window.weekDays.includes(day))
        .map((day) => WEEKDAYS[day])
        .join(' ')} · ${time}`;
    case 'monthly':
      return `Сарын ${window.monthDays.join(', ')} · ${time}`;
    case 'yearly':
      return `${monthDay(window.fromMonthDay)}–${monthDay(window.toMonthDay)} · ${time}`;
    default:
      return `Өдөр бүр · ${time}`;
  }
};

const momentText = (reason: Pick<PricingReason, 'window' | 'matchedMoment'>) => {
  if (reason.matchedMoment === 'orderCreated') return 'захиалга энэ цонхонд үүссэн';

  return reason.window ? 'тооцоо энэ цонхонд' : '';
};

/** The plan, its window and the moment that matched it. */
export const formatReason = (reason: PricingReason) =>
  [reason.planName, formatWindow(reason.window), momentText(reason)].filter(Boolean).join(' · ');

const clockTime = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;

/** Today: just the time; another day: its date as well. */
const formatWhen = (at: Date, now: Date) =>
  at.toDateString() === now.toDateString()
    ? clockTime(at)
    : `${at.getMonth() + 1}/${at.getDate()} ${clockTime(at)}`;

const minutesUntil = (at: Date, now: Date) =>
  Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 60_000));

export type ScheduleTone = 'active' | 'ending' | 'idle';

const describeActive = (status: ScheduleStatus, name: string, now: Date, hasOrder: boolean) => {
  if (status.matchedMoment === 'orderCreated' && (hasOrder || !status.endsAt)) {
    return { tone: 'active' as const, text: `${name} · захиалга цонхонд үүссэн тул хүчинтэй` };
  }

  if (!status.endsAt) return { tone: 'active' as const, text: `${name} · хүчинтэй` };

  const left = minutesUntil(status.endsAt, now);

  return left <= ENDING_SOON_MINUTES
    ? { tone: 'ending' as const, text: `${name} · ${left} минутын дараа дуусна` }
    : { tone: 'active' as const, text: `${name} · ${formatWhen(status.endsAt, now)} хүртэл` };
};

/**
 * One line per plan: what holds now and what comes next. A saved order that matched by its start
 * keeps the discount whenever the window closes.
 */
export const describeSchedule = (
  status: ScheduleStatus,
  now: Date,
  hasOrder: boolean,
): { tone: ScheduleTone; text: string } => {
  const name = status.planName || 'Үнийн хямдрал';

  if (status.active) return describeActive(status, name, now, hasOrder);

  // Open now, but this order was started before or after it.
  if (status.endsAt && status.scheduleMoment === 'orderCreated') {
    return { tone: 'idle', text: `${name} · захиалга цонхны гадна үүссэн` };
  }

  const parts = [name];

  if (status.endedAt) parts.push(`${formatWhen(status.endedAt, now)}-д дууссан`);

  if (status.startsAt) parts.push(`${formatWhen(status.startsAt, now)}-с эхэлнэ`);

  if (!status.endedAt && !status.startsAt) parts.push('одоо хүчингүй');

  return { tone: 'idle', text: parts.join(' · ') };
};

/** The next moment a line's price can change: a window closing or opening. */
export const nextBoundary = (statuses: ScheduleStatus[]) =>
  statuses
    .flatMap(({ endsAt, startsAt }) => [endsAt, startsAt])
    .filter((at): at is Date => at !== null)
    .map((at) => at.getTime())
    .toSorted((a, b) => a - b)[0];
