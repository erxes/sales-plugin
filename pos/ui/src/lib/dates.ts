const pad = (value: number) => String(value).padStart(2, '0');

/** `2026.11.22 14:05`, as the old client showed dates. */
export const formatDate = (date: Date | null | undefined) =>
  date
    ? `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    : '-';

/** A date input's value (`2026-11-22`) for a day. */
export const dayInput = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** The start of the day a date input names, in local time. */
export const startOfDay = (value: string) => new Date(`${value}T00:00:00`);

/** The end of the day a date input names, in local time. */
export const endOfDay = (value: string) => new Date(`${value}T23:59:59.999`);
