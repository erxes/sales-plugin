import { useDateRange } from '~/components/DateRangeMenu.tsx';
import { useFilterValue } from '~/components/ListFilter.tsx';
import { dayEnd, dayStart } from '~/lib/dates.ts';

/** The covers' filters from the address: `?date=from,to&cashier=<id>`, by shift end. */
export const useCoverFilters = () => {
  const { from, to } = useDateRange('date');
  const cashier = useFilterValue('cashier');
  const endFrom = dayStart(from);
  const endTo = dayEnd(to);

  const filters = {
    ...(endFrom ? { endFrom } : {}),
    ...(endTo ? { endTo } : {}),
    ...(cashier ? { userId: cashier } : {}),
  };

  return { filters, filtered: Object.keys(filters).length > 0 };
};

export type CoverFilters = ReturnType<typeof useCoverFilters>['filters'];
