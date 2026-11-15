import { useDateRange } from '~/components/DateRangeMenu.tsx';
import { useFilterList, useFilterValue } from '~/components/ListFilter.tsx';
import { dayEnd, dayStart } from '~/lib/dates.ts';
import { isOrderStatus, isOrderType } from '@/pos/labels.ts';

const paidOf = (value: string | null) => {
  if (value === 'yes') return { paid: true };

  if (value === 'no') return { paid: false };

  return {};
};

/**
 * The orders' filters from the address, as the filter bar keeps them:
 * `?searchValue=&date=2026-11-01,2026-11-14&status=a,b&type=a,b&paid=yes|no&branch=&department=`.
 * The dates are when the till took the order.
 */
export const useOrderFilters = () => {
  const search = useFilterValue('searchValue');
  const statuses = useFilterList('status').filter(isOrderStatus);
  const types = useFilterList('type').filter(isOrderType);
  const paid = useFilterValue('paid');
  const branchId = useFilterValue('branch');
  const departmentId = useFilterValue('department');
  const { from, to } = useDateRange('date');
  const createdFrom = dayStart(from);
  const createdTo = dayEnd(to);

  const filters = {
    ...(search ? { search } : {}),
    ...(createdFrom ? { createdFrom } : {}),
    ...(createdTo ? { createdTo } : {}),
    ...(statuses.length ? { statuses } : {}),
    ...(types.length ? { types } : {}),
    ...paidOf(paid),
    ...(branchId ? { branchId } : {}),
    ...(departmentId ? { departmentId } : {}),
  };

  return { filters, filtered: Object.keys(filters).length > 0 };
};

export type OrderFilters = ReturnType<typeof useOrderFilters>['filters'];
