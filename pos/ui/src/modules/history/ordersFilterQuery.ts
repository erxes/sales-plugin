import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { z } from 'zod';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import type { OrderListInput, OrderStatus } from '@/lib/types';
import { parseDateRange } from '@/modules/filter/date-filter/parseDateRange';

/** The orders' sorts, by their URL value. */
export const SORTS = {
  createdAt_desc: { label: 'Сүүлд нэмэгдсэн', sortField: 'createdAt', sortDirection: 'desc' },
  createdAt_asc: { label: 'Эхэлж нэмэгдсэн', sortField: 'createdAt', sortDirection: 'asc' },
  updatedAt_desc: { label: 'Сүүлд өөрчилсөн', sortField: 'updatedAt', sortDirection: 'desc' },
  updatedAt_asc: { label: 'Эхэлж өөрчилсөн', sortField: 'updatedAt', sortDirection: 'asc' },
} as const satisfies Record<
  string,
  { label: string } & Required<Pick<OrderListInput, 'sortField' | 'sortDirection'>>
>;

/** A key of `record`, and nothing it only inherits. */
const keyOf = <T extends object>(record: T) =>
  z.custom<Extract<keyof T, string>>(
    (value) => typeof value === 'string' && Object.hasOwn(record, value),
  );

/** The orders' filters as the URL keeps them, by erxes 3.0's names. */
export const OrdersFilterQuery = z.object({
  searchValue: z.string(),
  statuses: keyOf(ORDER_STATUS_LABELS),
  types: keyOf(ORDER_TYPE_LABELS),
  sort: keyOf(SORTS),
  isPaid: z.enum(['paid', 'notPaid']),
  slotCode: z.string(),
  isPreExclude: z.literal(true),
  /** Date filter tokens (`parseDateRange`): when the order was made, and when it is due. */
  created: z.string(),
  due: z.string(),
});

/**
 * The orders the URL's filters ask for. Without a date range, the last ten days through
 * tomorrow, last changed first. `statuses` limits the ones a page shows, as the kitchen does.
 */
export const useOrdersFilterInput = (statuses?: OrderStatus[]): OrderListInput => {
  const [query] = useMultiQueryState(OrdersFilterQuery);
  const created = parseDateRange(query.created);
  const due = parseDateRange(query.due);
  const status = query.statuses;
  const picked = status && (!statuses || statuses.includes(status)) ? [status] : undefined;
  const { sortField, sortDirection } = SORTS[query.sort ?? 'updatedAt_desc'];
  const today = new Date();

  return {
    search: query.searchValue,
    statuses: picked ?? statuses,
    types: query.types && [query.types],
    paid: query.isPaid && query.isPaid === 'paid',
    slotCode: query.slotCode,
    excludePre: query.isPreExclude,
    from: created?.from ?? startOfDay(subDays(today, 10)),
    to: created?.to ?? endOfDay(addDays(today, 1)),
    dueFrom: due?.from,
    dueTo: due?.to,
    sortField,
    sortDirection,
  };
};
