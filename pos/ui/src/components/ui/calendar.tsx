import { mn } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ComponentProps } from 'react';
import { DayPicker } from 'react-day-picker';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type CalendarProps = ComponentProps<typeof DayPicker>;

// The old client's calendar (react-day-picker 8), its classes under v9's names.
export const Calendar = ({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) => (
  <DayPicker
    showOutsideDays={showOutsideDays}
    className={cn('p-3', className)}
    locale={mn}
    classNames={{
      months: 'relative flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0',
      month: 'space-y-4',
      month_caption: 'flex justify-center pt-1 relative items-center h-7',
      caption_label: 'font-medium text-xs',
      nav: 'absolute inset-x-0 top-1 flex items-center justify-between px-1 z-10',
      button_previous: cn(
        buttonVariants({ variant: 'outline' }),
        'h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100',
      ),
      button_next: cn(
        buttonVariants({ variant: 'outline' }),
        'h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100',
      ),
      month_grid: 'w-full border-collapse space-y-1',
      weekdays: 'flex',
      weekday: 'text-slate-500 rounded-md w-8 font-normal text-[0.8rem]',
      week: 'flex w-full mt-2',
      day: 'text-center p-0 relative has-aria-[selected]:bg-slate-100 first:has-aria-[selected]:rounded-l-md last:has-aria-[selected]:rounded-r-md focus-within:relative focus-within:z-20',
      day_button: cn(
        buttonVariants({ variant: 'ghost' }),
        'h-8 w-8 p-0 font-normal aria-selected:opacity-100',
      ),
      today: 'bg-slate-100 text-slate-900 rounded-md',
      selected:
        '[&>button]:bg-slate-900 [&>button]:text-slate-50! [&>button]:hover:bg-slate-900 [&>button]:hover:text-slate-50 rounded-md',
      outside: 'text-slate-500 opacity-50',
      disabled: 'text-slate-500 opacity-50',
      range_middle: 'aria-selected:bg-slate-100 aria-selected:text-slate-900!',
      hidden: 'invisible',
      ...classNames,
    }}
    components={{
      Chevron: ({ orientation }) =>
        orientation === 'left' ? (
          <ChevronLeft className="h-4 w-4" />
        ) : (
          <ChevronRight className="h-4 w-4" />
        ),
    }}
    {...props}
  />
);
