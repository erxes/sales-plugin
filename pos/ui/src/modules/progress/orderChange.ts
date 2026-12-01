import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { kitchenTicketAtom } from '@/store/progress.store';

const useAfterChange = () => {
  const queryClient = useQueryClient();
  const printTicket = useSetAtom(kitchenTicketAtom);

  return async (order: Order) => {
    if (order.status === 'done') printTicket(order.id);

    await refreshOrders(queryClient);
  };
};

export const showError = ({ message }: Error) => toast({ variant: 'destructive', title: message });

export const useMarkReady = (id: string) => {
  const change = useMutation(
    orpc.orders.changeStatus.mutationOptions({ onSuccess: useAfterChange(), onError: showError }),
  );

  return { markReady: () => change.mutate({ id, status: 'done' }), isPending: change.isPending };
};

export const useMarkItem = () =>
  useMutation(
    orpc.orders.changeItemStatus.mutationOptions({
      onSuccess: useAfterChange(),
      onError: showError,
    }),
  );
