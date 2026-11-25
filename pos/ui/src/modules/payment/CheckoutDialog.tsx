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
import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import { checkoutDialogOpenAtom, currentPaymentTypeAtom } from '@/store/ui.store';
import { Ebarimt } from './Ebarimt';
import { GatewayEntry } from './GatewayEntry';
import { GATEWAY_PREFIX, paymentLabel } from './labels';
import { PaymentEntry } from './PaymentEntry';
import { PointsEntry } from './PointsEntry';
import { SelectPaymentType } from './SelectPaymentType';

const PaidType = ({ type, amount }: { type: string; amount: number }) => {
  const { currency } = useConfig();

  return (
    <div className="flex w-full items-center justify-between py-1.5 text-sm">
      <div className="text-muted-foreground">{type}</div>
      <div className="font-semibold tabular-nums">{formatMoney(amount, currency)}</div>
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

/** How the chosen type is taken: an online gateway's invoice, the buyer's points, or an amount. */
const EntryOf = ({ type }: { type: string }) => {
  const { config } = useConfig();

  if (type.startsWith(GATEWAY_PREFIX)) {
    return <GatewayEntry gatewayId={type.slice(GATEWAY_PREFIX.length)} />;
  }

  if (config.pos.paymentTypes.some((one) => one.walletId && one.type === type)) {
    return <PointsEntry type={type} />;
  }

  return <PaymentEntry />;
};

const PaymentSection = () => {
  const type = useAtomValue(currentPaymentTypeAtom);
  const { config } = useConfig();

  return (
    <div className="flex min-w-0 flex-auto flex-col overflow-hidden bg-surface p-6">
      <h2 className="mb-4 text-lg font-bold">
        {type ? paymentLabel(config, type) : 'Төлбөрийн хэлбэр сонгох'}
      </h2>
      <ScrollArea className="flex-1">
        {type ? <EntryOf key={type} type={type} /> : <SelectPaymentType />}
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

  const done = unpaid === 0;

  return (
    <div className="flex flex-auto flex-col">
      <p className="text-sm font-semibold text-muted-foreground">
        Захиалга <span className="tabular-nums text-foreground">#{order.number.split('_')[1]}</span>
      </p>
      <div className="mt-4 rounded-xl border bg-surface p-4">
        <p className="text-xs font-semibold text-muted-foreground">Нийт төлөх</p>
        <p className="text-4xl font-black leading-tight tracking-tight tabular-nums">
          {formatMoney(order.totalAmount, config.currency)}
        </p>
        <div
          className={cn(
            'mt-3 flex items-center justify-between rounded-lg px-3 py-2 text-sm font-bold',
            done ? 'bg-success text-success-foreground' : 'bg-background',
          )}
        >
          <span className="flex items-center gap-2">
            {done ? (
              <CheckCircle2Icon className="size-5" aria-hidden />
            ) : (
              <CircleIcon className="size-5 text-muted-foreground" aria-hidden />
            )}
            {done ? 'Бүрэн төлөгдсөн' : 'Үлдэгдэл'}
          </span>
          {!done && <span className="tabular-nums">{formatMoney(unpaid, config.currency)}</span>}
        </div>
      </div>
      <div className="mt-4 divide-y">
        {order.cashAmount > 0 && <PaidType type="Бэлнээр" amount={order.cashAmount} />}
        {order.mobileAmount > 0 && <PaidType type="Цахимаар" amount={order.mobileAmount} />}
        {[...others].map(([type, amount]) => (
          <PaidType key={type} type={paymentLabel(config, type)} amount={amount} />
        ))}
        <OrderDiscount items={order.items} />
      </div>
      {paid > 0 && (
        <Button
          variant="link"
          size="sm"
          className="self-start px-0 text-destructive"
          loading={clear.isPending}
          onClick={() => clear.mutate({ id: order.id })}
        >
          Төлбөр цуцлах
        </Button>
      )}
    </div>
  );
};

/** The payment dialog over the till: payment types on the left, the order and receipt on the right. */
export const CheckoutDialog = () => {
  const [open, setOpen] = useAtom(checkoutDialogOpenAtom);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="h-[min(720px,92vh)] w-[94vw] max-w-[1080px] md:w-[94vw] overflow-hidden rounded-2xl p-0 [&>button]:hidden">
        <DialogTitle className="sr-only">Төлбөр</DialogTitle>
        <DialogPrimitive.Close asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Хаах"
            className="absolute top-4 right-4 z-50 rounded-full"
          >
            <XIcon className="size-5" />
          </Button>
        </DialogPrimitive.Close>
        <div className="flex h-full items-stretch overflow-hidden">
          <PaymentSection />
          <div className="flex w-[380px] flex-none flex-col border-l bg-background p-6 pt-14">
            <DetailSection />
            <Ebarimt />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
