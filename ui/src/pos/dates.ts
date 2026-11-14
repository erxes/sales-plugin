/** A day as the address keeps it: `2026-11-14`, in local time. */
export const dayParam = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

const partsOf = (day: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  return match ? match.slice(1).map(Number) : undefined;
};

/** The first moment of a `YYYY-MM-DD` day, local time; undefined for anything else. */
export const dayStart = (day: string | null) => {
  const [year, month, date] = day ? (partsOf(day) ?? []) : [];

  return year && month && date ? new Date(year, month - 1, date) : undefined;
};

/** The last moment of a `YYYY-MM-DD` day, local time. */
export const dayEnd = (day: string | null) => {
  const [year, month, date] = day ? (partsOf(day) ?? []) : [];

  return year && month && date ? new Date(year, month - 1, date, 23, 59, 59, 999) : undefined;
};

export const formatDateTime = (value: Date | string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '';
