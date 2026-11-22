import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { onError } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { printOnlyNewItemsAtom } from '@/store/ui.store';

/**
 * The kitchen ticket printed on ordering, as the old till did when the POS prints tickets and has
 * no kitchen screen. Printing only new lines marks the lines it carried done, so the next ticket
 * leaves them out.
 */
export const useKitchenTicket = () => {
  const { config } = useConfig();
  const queryClient = useQueryClient();
  const onlyNew = useAtomValue(printOnlyNewItemsAtom);
  const [ticket, setTicket] = useState<{ orderId: string; lineIds: string[] } | null>(null);
  const { isActive, isPrint } = config.pos.kitchenScreen;

  const markDone = useMutation(
    orpc.orders.changeItemStatus.mutationOptions({ onError: ({ message }) => onError(message) }),
  );

  const printFor = (order: Order) => {
    if (isActive || !isPrint || order.isPre) return;

    const lineIds = order.items
      .filter((line) => !line.isPackage && line.status !== 'done')
      .map((line) => line.id);

    if (onlyNew && !lineIds.length) return;

    setTicket({ orderId: order.id, lineIds });
  };

  const printed = async (lineIds: string[]) => {
    setTicket(null);

    if (!onlyNew) return;

    await Promise.all(lineIds.map((id) => markDone.mutateAsync({ id, status: 'done' })));
    await refreshOrders(queryClient);
  };

  const element = ticket && (
    <PrintReceipt
      orderId={ticket.orderId}
      kind="kitchen"
      onlyNew={onlyNew}
      onDone={() => void printed(ticket.lineIds)}
    />
  );

  return { printFor, element };
};
