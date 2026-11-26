import { format } from 'date-fns';
import {
  FIXED_DATE_LABELS,
  parseHalfToken,
  parseMonthToken,
  parseQuarterToken,
  YEAR_TOKEN,
} from './dateTokens';
import { parseDateRange } from './parseDateRange';

/** How a date filter's token reads: `Өнөөдөр`, `2026 / 3-р сар`, `2026 Q1`, `2026.01.01 - …`. */
export const getDisplayValue = (value: string) => {
  const fixed = FIXED_DATE_LABELS[value];

  if (fixed) return fixed;

  const month = parseMonthToken(value);

  if (month) return `${month.year} / ${month.month + 1}-р сар`;

  const quarter = parseQuarterToken(value);

  if (quarter) return `${quarter.year} Q${quarter.quarter}`;

  const half = parseHalfToken(value);

  if (half) return `${half.year} H${half.half}`;

  if (YEAR_TOKEN.test(value)) return value.replace('-y', '');

  const range = value.includes(',') ? parseDateRange(value) : undefined;

  return range ? `${format(range.from, 'yyyy.MM.dd')} - ${format(range.to, 'yyyy.MM.dd')}` : '';
};
