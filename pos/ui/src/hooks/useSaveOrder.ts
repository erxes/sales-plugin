import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue, useSetAtom } from 'jotai';
import { onError } from '@/components/ui/use-toast';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { cartAtom } from '@/store/cart.store';
import {
  activeOrderIdAtom,
  buyerAtom,
  descriptionAtom,
  directDiscountAtom,
  directIsAmountAtom,
  dueAtAtom,
  isPreAtom,
  openOrderAtom,
  orderTypeAtom,
  slotCodeAtom,
} from '@/store/order.store';

type Button = 'order' | 'pay' | 'customer' | 'kitchen' | 'finish';

/** Saves the cart as the open order (a new one when none is open). */
export const useSaveOrder = (onSaved?: (order: Order, button: Button) => void) => {
  const queryClient = useQueryClient();
  const cart = useAtomValue(cartAtom);
  const id = useAtomValue(activeOrderIdAtom);
  const type = useAtomValue(orderTypeAtom);
  const slotCode = useAtomValue(slotCodeAtom);
  const description = useAtomValue(descriptionAtom);
  const isPre = useAtomValue(isPreAtom);
  const dueAt = useAtomValue(dueAtAtom);
  const buyer = useAtomValue(buyerAtom);
  const directDiscount = useAtomValue(directDiscountAtom);
  const directIsAmount = useAtomValue(directIsAmountAtom);
  const openOrder = useSetAtom(openOrderAtom);

  const mutation = useMutation(
    orpc.orders.save.mutationOptions({
      onSuccess: async (order, input) => {
        openOrder(order);
        queryClient.setQueryData(orpc.orders.detail.queryKey({ input: { id: order.id } }), order);
        await refreshOrders(queryClient);
        onSaved?.(order, input.buttonType ?? 'order');
      },
      onError: ({ message }) => onError(message),
    }),
  );

  const save = (buttonType: Button) =>
    mutation.mutate({
      id: id ?? undefined,
      type,
      slotCode,
      description: description || null,
      isPre,
      dueAt: isPre && dueAt ? new Date(dueAt) : null,
      buttonType,
      buyerType: buyer?.kind ?? null,
      buyerId: buyer?.id ?? null,
      buyerName: buyer?.name ?? null,
      directDiscount,
      directIsAmount,
      items: cart.map((item) => ({
        id: item.id,
        productId: item.productId,
        quantity: item.quantity,
        isTake: item.isTake,
        description: item.description || null,
        status: item.status,
      })),
    });

  return { save, loading: mutation.isPending, button: mutation.variables?.buttonType };
};
