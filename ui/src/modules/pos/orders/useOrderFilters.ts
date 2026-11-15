import { dayEnd, dayStart } from '~/lib/dates.ts';
import { isOrderStatus, isOrderType } from '@/pos/labels.ts';
import { useSearchState } from '@/pos/useSearchState.ts';

const listOf = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

const paidOf = (value: string | null) => {
  if (value === 'yes') return { paid: true };

  if (value === 'no') return { paid: false };

  return {};
};

/**
 * The orders' filters, kept in the address so a filtered list can be shared:
 * `?q=&from=2026-11-01&to=2026-11-14&status=a,b&type=a,b&paid=yes|no&branch=&department=&order=<id>`.
 * The dates are when the till took the order.
 */
export const useOrderFilters = () => {
  const { params, set } = useSearchState('order');
  const statuses = listOf(params.get('status')).filter(isOrderStatus);
  const types = listOf(params.get('type')).filter(isOrderType);
  const createdFrom = dayStart(params.get('from'));
  const createdTo = dayEnd(params.get('to'));

  const filters = {
    ...(params.get('q') ? { search: params.get('q') ?? '' } : {}),
    ...(createdFrom ? { createdFrom } : {}),
    ...(createdTo ? { createdTo } : {}),
    ...(statuses.length ? { statuses } : {}),
    ...(types.length ? { types } : {}),
    ...paidOf(params.get('paid')),
    ...(params.get('branch') ? { branchId: params.get('branch') ?? '' } : {}),
    ...(params.get('department') ? { departmentId: params.get('department') ?? '' } : {}),
  };

  return { params, filters, openOrderId: params.get('order'), set };
};

export type OrderFilterState = ReturnType<typeof useOrderFilters>;
