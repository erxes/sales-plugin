/**
 * A date filter's URL value is a token: a fixed range (`today`, `last-7-days`), a month
 * (`2026-Mar`), a quarter (`2026-quarter-1`), a half (`2026-half-2`), a year (`2026-y`) or two ISO
 * dates (`<from>,<to>`).
 */
export const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const QUARTERS = ['quarter-1', 'quarter-2', 'quarter-3', 'quarter-4'];

export const HALVES = ['half-1', 'half-2'];

export const FIXED_DATE_LABELS: Record<string, string> = {
  today: 'Өнөөдөр',
  'in-the-past': 'Бүх хугацаанд',
  'last-1-day': 'Сүүлийн 1 өдөр',
  'last-3-days': 'Сүүлийн 3 өдөр',
  'last-7-days': 'Сүүлийн 7 өдөр',
  'last-3-months': 'Сүүлийн 3 сар',
};

export const FIXED_DATES = Object.keys(FIXED_DATE_LABELS);

const QUARTER_TOKEN = /^(\d{4})-quarter-([1-4])$/;
const HALF_TOKEN = /^(\d{4})-half-([12])$/;
const MONTH_TOKEN = /^(\d{4})-([A-Z][a-z]{2})$/;

export const YEAR_TOKEN = /^\d{4}-y$/;

/** The year and the part (month 0–11, quarter 1–4, half 1–2) a token names, or null. */
const parsePart = (pattern: RegExp, value: string) => {
  const [, year, part] = pattern.exec(value) ?? [];

  if (!year || !part) return null;

  return { year: Number.parseInt(year, 10), part };
};

export const parseMonthToken = (value: string) => {
  const parsed = parsePart(MONTH_TOKEN, value);
  const month = parsed ? MONTHS.indexOf(parsed.part) : -1;

  return parsed && month > -1 ? { year: parsed.year, month } : null;
};

export const parseQuarterToken = (value: string) => {
  const parsed = parsePart(QUARTER_TOKEN, value);

  return parsed ? { year: parsed.year, quarter: Number.parseInt(parsed.part, 10) } : null;
};

export const parseHalfToken = (value: string) => {
  const parsed = parsePart(HALF_TOKEN, value);

  return parsed ? { year: parsed.year, half: Number.parseInt(parsed.part, 10) } : null;
};

/** The dialog's tab for a token. */
export const getActiveTab = (value: string) => {
  if (parseHalfToken(value)) return 'halfYear';

  if (parseQuarterToken(value)) return 'quarter';

  if (parseMonthToken(value)) return 'month';

  if (YEAR_TOKEN.test(value)) return 'year';

  return 'day';
};

/** The years the dialog offers: `before` years back to `after` years ahead. */
export const getYears = (before: number, after: number) => {
  const current = new Date().getFullYear();

  return Array.from({ length: before + after + 1 }, (_, index) => current - before + index);
};
