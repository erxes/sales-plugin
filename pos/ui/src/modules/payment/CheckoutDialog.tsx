import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue } from 'jotai';
import { CheckCircle2Icon, CircleIcon, XIcon } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { onError } from '@/components/ui/use-toast';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import { checkoutDialogOpenAtom, currentPaymentTypeAtom } from '@/store/ui.store';
import { Ebarimt } from './Ebarimt';
import { GatewayEntry } from './GatewayEntry';
import { GATEWAY_PREFIX, paymentLabel } from './labels';
import { PaymentEntry } from './PaymentEntry';
import { SelectPaymentType } from './SelectPaymentType';

const PaidType = ({ type, amount }: { type: string; amount: number }) => {
  const { currency } = useConfig();

  return (
    <div className="mb-2 flex items-center justify-between w-full max-w-[250px] text-sm">
      <div className="text-slate-500">{type}</div>
      <div className="font-bold">{formatMoney(amount, currency)}</div>
    </div>
  );
};

/** The order before discounts, and what pricing plans, a coupon and the cashier took off, when anything. */
const OrderDiscount = ({
  items,
}: {
  items: { unitPrice: number; quantity: number; discount: number }[];
}) => {
  const discount = items.reduce((sum, item) => sum + item.discount, 0);

  if (!discount) return null;

  const gross = items.reduce((sum, item) => sum + Math.round(item.unitPrice * item.quantity), 0);

  return (
    <>
      <PaidType type="Нийт дүн" amount={gross} />
      <PaidType type="Хөнгөлөлт" amount={discount} />
    </>
  );
};

const PaymentSection = () => {
  const type = useAtomValue(currentPaymentTypeAtom);
  const { config } = useConfig();

  return (
    <div className="flex overflow-hidden flex-col mr-4 w-7/12">
      <h2 className="mb-3 text-base font-bold">
        {type ? `${paymentLabel(config, type)}:` : 'Төлбөрийн нөхцөлөө сонгоно уу.'}
      </h2>
      <ScrollArea className="flex-1">
        {!type && <SelectPaymentType />}
        {type?.startsWith(GATEWAY_PREFIX) && (
          <GatewayEntry key={type} gatewayId={type.slice(GATEWAY_PREFIX.length)} />
        )}
        {type && !type.startsWith(GATEWAY_PREFIX) && <PaymentEntry key={type} />}
      </ScrollArea>
    </div>
  );
};

const DetailSection = () => {
  const queryClient = useQueryClient();
  const { order, unpaid, paid } = useActiveOrder();
  const { config } = useConfig();

  const clear = useMutation(
    orpc.orders.clearPayments.mutationOptions({
      onSuccess: (saved) =>
        queryClient.setQueryData(orpc.orders.detail.queryKey({ input: { id: saved.id } }), saved),
      onError: ({ message }) => onError(message),
    }),
  );

  if (!order) return null;

  const others = new Map<string, number>();

  for (const one of order.paidAmounts)
    others.set(one.type, (others.get(one.type) ?? 0) + one.amount);

  return (
    <div className="flex flex-col flex-auto gap-3 items-center pt-4">
      <h2 className="pb-5 text-base font-black text-center text-slate-600">
        Захиалын дугаар: {order.number.split('_')[1]}
      </h2>
      <div className="flex justify-center items-center h-20">
        {unpaid === 0 ? (
          <CheckCircle2Icon className="w-20 h-20 text-emerald-600 animate-bounce" />
        ) : (
          <CircleIcon className="w-20 h-20 text-slate-400" />
        )}
      </div>
      <div className="text-center">
        <h1 className="text-xl font-black">{formatMoney(order.totalAmount, config.currency)}</h1>
        <p className="text-semibold text-slate-600">Нийт төлөх</p>
      </div>
      <div className="flex flex-col items-center w-full">
        {paid > 0 && <p className="block pb-2 text-sm font-medium">Төлбөрийн төрөл:</p>}
        {order.cashAmount > 0 && <PaidType type="Бэлнээр" amount={order.cashAmount} />}
        {order.mobileAmount > 0 && <PaidType type="Цахимаар" amount={order.mobileAmount} />}
        {[...others].map(([type, amount]) => (
          <PaidType key={type} type={paymentLabel(config, type)} amount={amount} />
        ))}
        <OrderDiscount items={order.items} />
        <PaidType type="Үлдэгдэл дүн" amount={unpaid} />
        {paid > 0 && (
          <Button
            variant="link"
            size="sm"
            loading={clear.isPending}
            onClick={() => clear.mutate({ id: order.id })}
          >
            Төлбөр цуцлах
          </Button>
        )}
      </div>
    </div>
  );
};

/** The payment dialog over the till: payment types on the left, the order and receipt on the right. */
export const CheckoutDialog = () => {
  const [open, setOpen] = useAtom(checkoutDialogOpenAtom);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-[75vw] h-[680px] p-0 bg-black text-white border-slate-800 [&>button]:hidden">
        <DialogTitle className="sr-only">Төлбөр</DialogTitle>
        <DialogPrimitive.Close asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Хаах"
            className="absolute top-4 right-4 z-50 text-white rounded-full bg-white/10 hover:bg-white/20 hover:text-white"
          >
            <XIcon className="w-5 h-5" />
          </Button>
        </DialogPrimitive.Close>
        <div className="flex h-full w-auto min-w-[880px] items-stretch p-4 overflow-hidden">
          <PaymentSection />
          <div className="flex flex-col p-5 w-5/12 text-black bg-white rounded-3xl">
            <DetailSection />
            <Ebarimt />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
