import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
  filterDialogButtonClass,
  filterDialogClass,
  filterDialogOverlayClass,
} from '../filterClassNames';
import { useFilterContext } from '../FilterProvider';
import { useFilterQueryState } from '../useFilterQueryState';
import { DateFilterRadioGroup } from './DateFilterRadioGroup';
import { getActiveTab, HALVES, MONTHS, QUARTERS } from './dateTokens';
import { parseDateRange } from './parseDateRange';

const TABS = [
  { value: 'day', label: 'Өдөр' },
  { value: 'month', label: 'Сар' },
  { value: 'quarter', label: 'Улирал' },
  { value: 'halfYear', label: 'Хагас жил' },
  { value: 'year', label: 'Жил' },
];

const PERIODS = [
  { tab: 'month', items: MONTHS, className: 'grid grid-cols-2' },
  { tab: 'quarter', items: QUARTERS, className: 'flex flex-col' },
  { tab: 'halfYear', items: HALVES, className: 'flex flex-col' },
  { tab: 'year', items: undefined, className: 'flex flex-col' },
];

const DateRangeDialogHeader = ({ label }: { label: string }) => (
  <DialogHeader className="space-y-3 p-6">
    <DialogTitle className="text-sm font-semibold">{label}</DialogTitle>
    <div>
      <TabsList className="h-8">
        {TABS.map((item) => (
          <TabsTrigger key={item.value} value={item.value}>
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  </DialogHeader>
);

const DateRangeDialogContent = ({
  label,
  value,
  onApply,
  onCancel,
}: {
  label: string;
  value: string | null;
  onApply: (value: string) => void;
  onCancel: () => void;
}) => {
  const [tab, setTab] = useState(() => (value ? getActiveTab(value) : 'day'));
  const [range, setRange] = useState<DateRange | undefined>(() => parseDateRange(value));
  const [current, setCurrent] = useState(value);

  const pickRange = (next: DateRange | undefined) => {
    setRange(next);
    setCurrent(
      next?.from ? `${next.from.toISOString()},${(next.to ?? next.from).toISOString()}` : null,
    );
  };

  return (
    <DialogContent
      hideClose
      overlayClassName={filterDialogOverlayClass}
      className={cn(filterDialogClass, 'max-w-xl gap-0 p-0')}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <DateRangeDialogHeader label={label} />
        <div className="flex h-88 justify-center overflow-auto border-y border-muted py-6">
          <TabsContent value="day" className="mt-0 self-center outline-hidden">
            <Calendar
              mode="range"
              numberOfMonths={2}
              fixedWeeks
              defaultMonth={range?.from}
              selected={range}
              onSelect={pickRange}
            />
          </TabsContent>
          {PERIODS.map((period) => (
            <TabsContent key={period.tab} value={period.tab} className="mt-0 w-full outline-hidden">
              <DateFilterRadioGroup
                items={period.items}
                className={period.className}
                value={current}
                onValueChange={setCurrent}
              />
            </TabsContent>
          ))}
        </div>
        <DialogFooter className="p-6">
          <Button
            type="button"
            variant="ghost"
            className={filterDialogButtonClass}
            onClick={onCancel}
          >
            Болих
          </Button>
          <Button
            type="button"
            className={filterDialogButtonClass}
            disabled={!current}
            onClick={() => current && onApply(current)}
          >
            Хэрэглэх
          </Button>
        </DialogFooter>
      </Tabs>
    </DialogContent>
  );
};

/** The dialog for any date range of a date filter: days on a calendar, or a month to a year. */
export const FilterDialogDateView = ({
  filterKey,
  label,
}: {
  filterKey: string;
  label?: string;
}) => {
  const { resetFilterState } = useFilterContext();
  const [value, setValue] = useFilterQueryState(filterKey, z.string());

  return (
    <DateRangeDialogContent
      label={label ?? filterKey}
      value={value}
      onCancel={resetFilterState}
      onApply={(next) => {
        setValue(next);
        resetFilterState();
      }}
    />
  );
};
