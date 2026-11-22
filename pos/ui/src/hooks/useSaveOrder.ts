import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSetAtom } from 'jotai';
import { onError } from '@/components/ui/use-toast';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { openOrderAtom } from '@/store/order.store';
import { useOrderInput } from './useOrderInput';

type Button = 'order' | 'pay' | 'customer' | 'kitchen' | 'finish';

/** Saves the cart as the open order (a new one when none is open). */
export const useSaveOrder = (onSaved?: (order: Order, button: Button) => void) => {
  const queryClient = useQueryClient();
  const input = useOrderInput();
  const openOrder = useSetAtom(openOrderAtom);

  const mutation = useMutation(
    orpc.orders.save.mutationOptions({
      onSuccess: async (order, saved) => {
        openOrder(order);
        queryClient.setQueryData(orpc.orders.detail.queryKey({ input: { id: order.id } }), order);
        await refreshOrders(queryClient);
        onSaved?.(order, saved.buttonType ?? 'order');
      },
      onError: ({ message }) => onError(message),
    }),
  );

  const save = (buttonType: Button) => mutation.mutate({ ...input, buttonType });

  return { save, loading: mutation.isPending, button: mutation.variables?.buttonType };
};
