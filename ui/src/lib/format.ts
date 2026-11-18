import { useFormat } from 'erxes-ui';

type DateValue = Date | string | null | undefined;

/** Dates in the UI's language; a missing date reads as ''. */
export const useDates = () => {
  const format = useFormat();

  return {
    date: (value: DateValue) => (value ? format.date(value) : ''),
    dateTime: (value: DateValue) => (value ? format.dateTime(value) : ''),
  };
};
