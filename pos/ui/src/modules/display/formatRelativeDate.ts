import {
  differenceInDays,
  differenceInSeconds,
  formatDistance,
  formatDistanceStrict,
  isToday,
  startOfDay,
} from 'date-fns';
import { mn } from 'date-fns/locale';

/**
 * How long ago (or until) `date` is, in Mongolian: `Саяхан` within a minute, to the minute within a
 * day, else to the day. With `dayPrecision` it is always to the day, and today reads `Өнөөдөр`.
 */
export const formatRelativeDate = (date: Date, dayPrecision = false) => {
  const now = new Date();

  if (dayPrecision && isToday(date)) return 'Өнөөдөр';

  if (!dayPrecision && Math.abs(differenceInSeconds(date, now)) < 60) return 'Саяхан';

  if (dayPrecision || Math.abs(differenceInDays(date, now)) >= 1)
    return formatDistance(startOfDay(date), startOfDay(now), { addSuffix: true, locale: mn });

  return formatDistance(date, now, { addSuffix: true, locale: mn });
};

/** How long ago `date` is, without the suffix: `5 минут`. */
export const formatRelativeDateShort = (date: Date) =>
  formatDistanceStrict(date, new Date(), { locale: mn });
