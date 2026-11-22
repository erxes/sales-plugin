import { format } from 'date-fns';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export const DatePicker = ({
  date,
  setDate,
  toDate,
  className,
}: {
  date?: Date;
  setDate: (date: Date | undefined) => void;
  /** The last day that may be picked. */
  toDate?: Date;
  className?: string;
}) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button
        variant="outline"
        className={cn(
          'w-[250px] justify-start text-left font-normal',
          !date && 'text-muted-foreground',
          className,
        )}
      >
        <CalendarIcon className="mr-2 h-4 w-4" />
        {date ? format(date, 'yyyy.MM.dd') : <span>Pick a date</span>}
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-auto p-0">
      <Calendar
        mode="single"
        selected={date}
        onSelect={setDate}
        disabled={toDate ? { after: toDate } : undefined}
        autoFocus
      />
    </PopoverContent>
  </Popover>
);
