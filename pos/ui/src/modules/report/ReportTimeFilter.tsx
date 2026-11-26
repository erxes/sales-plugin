import { ClockIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Filter } from '@/modules/filter/Filter';
import {
  filterDialogButtonClass,
  filterDialogClass,
  filterDialogOverlayClass,
} from '@/modules/filter/filterClassNames';
import { useFilterContext } from '@/modules/filter/FilterProvider';
import { useFilterQueryState } from '@/modules/filter/useFilterQueryState';
import { DEFAULT_TIME, LABELS, splitTimeRange, TimeRangeSchema } from './reportFilter';

const TimeInput = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-xs font-medium text-muted-foreground">{label}</span>
    <Input
      type="time"
      required
      aria-label={`${label} цаг`}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-7 rounded-sm border-0 px-3 text-[13px] font-medium tabular-nums shadow-xs"
    />
  </label>
);

/** The dialog for the time of day the range starts and ends at. */
export const ReportTimeFilterDialogView = () => {
  const { resetFilterState } = useFilterContext();
  const [query, setQuery] = useFilterQueryState('time', TimeRangeSchema);
  const initial = splitTimeRange(query);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);

  const apply = () => {
    const value = `${start}-${end}`;

    setQuery(value === DEFAULT_TIME || !TimeRangeSchema.safeParse(value).success ? null : value);
    resetFilterState();
  };

  return (
    <DialogContent
      hideClose
      overlayClassName={filterDialogOverlayClass}
      className={filterDialogClass}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-medium">{LABELS.time}аар шүүх</DialogTitle>
        </DialogHeader>
        <div className="my-4 grid grid-cols-2 gap-3">
          <TimeInput label="Эхлэх" value={start} onChange={setStart} />
          <TimeInput label="Дуусах" value={end} onChange={setEnd} />
        </div>
        <DialogFooter className="sm:space-x-3">
          <Button
            type="button"
            variant="outline"
            className={filterDialogButtonClass}
            onClick={resetFilterState}
          >
            Болих
          </Button>
          <Button type="submit" className={filterDialogButtonClass}>
            Хэрэглэх
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
};

/** The time range in the bar; a click opens its dialog. */
export const ReportTimeFilterBar = () => {
  const [query] = useFilterQueryState('time', TimeRangeSchema);
  const { start, end } = splitTimeRange(query);

  return (
    <Filter.BarItem queryKey="time">
      <Filter.BarName>
        <ClockIcon />
        {LABELS.time}
      </Filter.BarName>
      <Filter.BarButton filterKey="time" inDialog>
        <span className="tabular-nums">
          {start} – {end}
        </span>
      </Filter.BarButton>
    </Filter.BarItem>
  );
};
