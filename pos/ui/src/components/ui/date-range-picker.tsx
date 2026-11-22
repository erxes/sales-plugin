import { format } from 'date-fns';
import { Calendar as CalendarIcon } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/** Picks a range of days over two months, as the old client's cash-up list filtered. */
export const DatePickerWithRange = ({
  date,
  setDate,
  toDate,
}: {
  date: DateRange | undefined;
  setDate: (range: DateRange | undefined) => void;
  /** The last day that may be picked. */
  toDate?: Date;
}) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button
        variant="outline"
        className={cn(
          'w-full min-w-[220px] justify-start text-left font-normal',
          !date && 'text-muted-foreground',
        )}
      >
        <CalendarIcon className="mr-2 h-4 w-4" />
        {date?.from ? (
          <>
            {format(date.from, 'LLL dd, y')}
            {date.to && <> - {format(date.to, 'LLL dd, y')}</>}
          </>
        ) : (
          <span>Огноо сонгоx</span>
        )}
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-auto p-0" align="start">
      <Calendar
        autoFocus
        mode="range"
        defaultMonth={date?.from}
        selected={date}
        onSelect={setDate}
        numberOfMonths={2}
        disabled={toDate ? { after: toDate } : undefined}
      />
    </PopoverContent>
  </Popover>
);
