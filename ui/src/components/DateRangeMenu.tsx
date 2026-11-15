import { Calendar, useFilterContext, useFormat } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { dayParam, dayStart } from '~/lib/dates.ts';
import { useFilterList } from './ListFilter.tsx';

/** A from–to day range, kept as `?<key>=2026-11-01,2026-11-14`. */
export const useDateRange = (filterKey: string) => {
  const [from = null, to = null] = useFilterList(filterKey);

  return { from, to };
};

export const DateRangeMenu = ({ filterKey }: { filterKey: string }) => {
  const { resetFilterState } = useFilterContext();
  const [, setValue] = useQueryState(filterKey);
  const { from, to } = useDateRange(filterKey);
  const [range, setRange] = useState({ from: dayStart(from), to: dayStart(to) });

  return (
    <Calendar
      mode="range"
      numberOfMonths={1}
      selected={range}
      onSelect={(next) => {
        setRange({ from: next?.from, to: next?.to });

        if (!next?.from) {
          void setValue(null);

          return;
        }

        // The first click picks one day; the second, a different one, ends the range.
        void setValue(`${dayParam(next.from)},${dayParam(next.to ?? next.from)}`);

        if (next.to && next.to.getTime() !== next.from.getTime()) resetFilterState();
      }}
    />
  );
};

export const DateRangeValue = ({ filterKey }: { filterKey: string }) => {
  const format = useFormat();
  const { from, to } = useDateRange(filterKey);
  const start = dayStart(from);
  const end = dayStart(to);

  return [start, end].map((day) => (day ? format.date(day) : '…')).join(' – ');
};
