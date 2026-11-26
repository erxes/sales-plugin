import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue, useSetAtom } from 'jotai';
import { CheckCircleIcon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { SplitButton } from '@/components/ui/split-button';
import { onError, toast } from '@/components/ui/use-toast';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { useSaveOrder } from '@/hooks/useSaveOrder';
import { OUT_TYPES, SALE_TYPES } from '@/lib/constants';
import { orpc, refreshOrders } from '@/lib/orpc';
import { cartAtom, cartChangedAtom } from '@/store/cart.store';
import { orderTypeAtom, setInitialAtom } from '@/store/order.store';
import { checkoutDialogOpenAtom, currentPaymentTypeAtom } from '@/store/ui.store';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { useKitchenTicket } from './KitchenTicket';
import { OrderSettings } from './OrderSettings';

/** Closes a stock-out order (spend, loss, reject): saved and closed with nothing paid. */
const OrderFinish = ({ disabled }: { disabled: boolean }) => {
  const queryClient = useQueryClient();
  const setInitial = useSetAtom(setInitialAtom);
  const { config } = useConfig();

  const finish = useMutation(
    orpc.orders.finish.mutationOptions({
      onSuccess: async () => {
        setInitial(config.pos.allowTypes[0]);
        await refreshOrders(queryClient);
      },
      onError: ({ message }) => onError(message),
    }),
  );

  const { save, loading } = useSaveOrder((order) => finish.mutate({ id: order.id }));

  return (
    <Button
      size="lg"
      className="col-span-2 h-14 w-full rounded-lg text-base"
      loading={loading || finish.isPending}
      disabled={disabled}
      onClick={() => save('finish')}
    >
      Бүртгэж хаах
    </Button>
  );
};

/** Order (to the kitchen), print a bill for the customer, or pay. */
export const BuyAction = () => {
  const [printing, setPrinting] = useState<string | null>(null);
  const cart = useAtomValue(cartAtom);
  const changed = useAtomValue(cartChangedAtom);
  const type = useAtomValue(orderTypeAtom);
  const { order } = useActiveOrder();
  const setDialogOpen = useSetAtom(checkoutDialogOpenAtom);
  const setPaymentType = useSetAtom(currentPaymentTypeAtom);

  const openPayment = () => {
    setPaymentType(null);
    setDialogOpen(true);
  };

  const kitchen = useKitchenTicket();
  const setInitial = useSetAtom(setInitialAtom);
  const { config, currency } = useConfig();
  const { total } = useCartPrices();

  const { save, loading, button } = useSaveOrder((saved, pressed) => {
    if (pressed === 'pay') openPayment();

    if (pressed === 'customer') setPrinting(saved.id);

    // Ordered, it goes to the kitchen and waits in the header and on its table: the till clears
    // for the next order.
    if (pressed === 'order') {
      kitchen.printFor(saved);
      setInitial(config.pos.allowTypes[0]);
      toast({
        variant: 'success',
        description: `#${saved.number.split('_')[1] ?? saved.number} захиалга бүртгэгдлээ`,
      });
    }
  });

  const disabled = loading || !cart.length;

  return (
    <>
      <div className="col-span-2 flex gap-2">
        <OrderSettings />
        <SplitButton
          size="lg"
          variant="outline"
          className="flex-auto"
          onClick={() => save('order')}
          loading={loading && button !== 'pay'}
          disabled={disabled || OUT_TYPES.includes(type)}
          options={
            <>
              <DropdownMenuItem onClick={() => save('order')}>
                <CheckCircleIcon size={16} className="mr-2" />
                Захиалах
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => save('customer')}>
                <PrinterIcon size={16} className="mr-2" />
                Түр баримт хэвлэх
              </DropdownMenuItem>
            </>
          }
        >
          Захиалах
        </SplitButton>
      </div>
      {SALE_TYPES.includes(type) ? (
        <Button
          size="lg"
          className="col-span-2 h-14 w-full justify-between rounded-lg px-5 text-base"
          loading={loading && button === 'pay'}
          disabled={disabled}
          onClick={() => (order && !changed ? openPayment() : save('pay'))}
        >
          <span>Төлбөр авах</span>
          <span className="tabular-nums">{formatMoney(total, currency)}</span>
        </Button>
      ) : (
        <OrderFinish disabled={disabled} />
      )}
      {printing && (
        <PrintReceipt orderId={printing} kind="customer" onDone={() => setPrinting(null)} />
      )}
      {kitchen.element}
    </>
  );
};
