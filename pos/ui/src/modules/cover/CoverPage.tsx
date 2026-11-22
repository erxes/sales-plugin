import { useQuery } from '@tanstack/react-query';
import { endOfDay, startOfDay, subDays } from 'date-fns';
import { AlarmPlusIcon } from 'lucide-react';
import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { DatePickerWithRange } from '@/components/ui/date-range-picker';
import { orpc } from '@/lib/orpc';
import { CoverLayout } from './CoverLayout';
import { CoverTable } from './CoverTable';

/** Cash-ups that ended in the picked days (the last fortnight at first), and a new one. */
export const CoverPage = () => {
  const [range, setRange] = useState<DateRange | undefined>(() => ({
    from: subDays(new Date(), 15),
    to: new Date(),
  }));

  const { data, isLoading } = useQuery(
    orpc.covers.list.queryOptions({
      input: {
        from: range?.from && startOfDay(range.from),
        to: range?.to && endOfDay(range.to),
        perPage: 100,
      },
    }),
  );

  return (
    <CoverLayout>
      <div className="flex flex-auto flex-col px-5 py-4">
        <div className="flex items-center justify-between">
          <div className="flex space-x-4">
            <DatePickerWithRange toDate={new Date()} date={range} setDate={setRange} />
          </div>
          <Button Component={Link} to="/cover/detail">
            <AlarmPlusIcon className="mr-2 h-4 w-4" />
            Нэмэх
          </Button>
        </div>
        {!isLoading && <CoverTable covers={data ?? []} />}
      </div>
    </CoverLayout>
  );
};
