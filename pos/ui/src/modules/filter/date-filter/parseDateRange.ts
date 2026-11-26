import { endOfDay, startOfDay, subDays, subMonths } from 'date-fns';
import { parseHalfToken, parseMonthToken, parseQuarterToken, YEAR_TOKEN } from './dateTokens';

type DateRange = { from: Date; to: Date };

const fixedRange = (value: string, today: Date): DateRange | undefined => {
  const to = endOfDay(today);

  switch (value) {
    case 'today':
      return { from: startOfDay(today), to };
    case 'in-the-past':
      return { from: new Date(1979, 0, 1), to };
    case 'last-1-day':
      return { from: startOfDay(subDays(today, 1)), to };
    case 'last-3-days':
      return { from: startOfDay(subDays(today, 3)), to };
    case 'last-7-days':
      return { from: startOfDay(subDays(today, 7)), to };
    case 'last-3-months':
      return { from: startOfDay(subMonths(today, 3)), to };
    default:
      return undefined;
  }
};

/** From the first day of month `from` to the last day of month `to` (0-based). */
const months = (year: number, from: number, to: number): DateRange => ({
  from: new Date(year, from, 1),
  to: endOfDay(new Date(year, to + 1, 0)),
});

const explicitRange = (value: string): DateRange | undefined => {
  const [fromValue = '', toValue = ''] = value.split(',');
  const from = new Date(fromValue);
  const to = new Date(toValue);

  if (Number.isNaN(from.getTime())) return undefined;

  return { from: startOfDay(from), to: endOfDay(Number.isNaN(to.getTime()) ? from : to) };
};

/** The dates a date filter's token covers, or undefined when it names none. */
export const parseDateRange = (value: string | null | undefined): DateRange | undefined => {
  if (!value) return undefined;

  const fixed = fixedRange(value, new Date());

  if (fixed) return fixed;

  const month = parseMonthToken(value);

  if (month) return months(month.year, month.month, month.month);

  const quarter = parseQuarterToken(value);

  if (quarter) return months(quarter.year, (quarter.quarter - 1) * 3, quarter.quarter * 3 - 1);

  const half = parseHalfToken(value);

  if (half) return months(half.year, (half.half - 1) * 6, half.half * 6 - 1);

  if (YEAR_TOKEN.test(value)) return months(Number.parseInt(value, 10), 0, 11);

  if (value.includes(',')) return explicitRange(value);

  return undefined;
};
