import { endOfDay, startOfDay } from 'date-fns';
import { z } from 'zod';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { parseDateRange } from '@/modules/filter/date-filter/parseDateRange';

/** The change logs' filters in the URL: part of an order's number, source, user, dates. */
export const OrderLogsQuery = z.object({
  searchValue: z.string().trim().min(1).max(50),
  source: z.enum(['order', 'cart', 'cover']),
  user: z.string().min(1),
  created: z.string().min(1),
});

export const ORDER_LOGS_FILTER_ID = 'order-logs';

/** What the hub is asked for: the URL's filters, today's logs when no dates are picked. */
export const useOrderLogsVariables = () => {
  const [queries] = useMultiQueryState(OrderLogsQuery);
  const range = parseDateRange(queries.created);
  const today = new Date();

  return {
    orderNumber: queries.searchValue,
    source: queries.source,
    userId: queries.user,
    from: range?.from ?? startOfDay(today),
    to: range?.to ?? endOfDay(today),
  };
};
