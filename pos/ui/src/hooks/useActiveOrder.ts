import { useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { orpc } from '@/lib/orpc';
import { activeOrderIdAtom } from '@/store/order.store';

/** The order the till has open, with what is paid and what is left. */
export const useActiveOrder = () => {
  const id = useAtomValue(activeOrderIdAtom);

  const { data: order, isLoading } = useQuery({
    ...orpc.orders.detail.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  const paid = order
    ? order.cashAmount +
      order.mobileAmount +
      order.paidAmounts.reduce((sum, one) => sum + one.amount, 0)
    : 0;

  return { order, isLoading, paid, unpaid: (order?.totalAmount ?? 0) - paid };
};
