import { toIsoDay, useFormat } from 'erxes-ui';

type DateValue = Date | string | null | undefined;

/** Dates in the UI's language; a missing date reads as ''. */
export const useDates = () => {
  const format = useFormat();

  return {
    date: (value: DateValue) => (value ? format.date(value) : ''),
    dateTime: (value: DateValue) => (value ? format.dateTime(value) : ''),
  };
};

/** A date as the local day erxes-ui's `DateField` shows, `yyyy-MM-dd`. */
export const isoDayOf = (value: DateValue) => (value ? toIsoDay(new Date(value)) : null);

/** A day `DateField` saved, as that local day's midnight: what its calendar picked. */
export const fromIsoDay = (day: string | null) => (day ? new Date(`${day}T00:00:00`) : null);

/** A last day `DateField` saved, as the end of that local day: it works all of that day. */
export const endOfIsoDay = (day: string | null) => (day ? new Date(`${day}T23:59:59.999`) : null);
