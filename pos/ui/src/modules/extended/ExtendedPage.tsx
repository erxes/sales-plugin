import { useAtomValue } from 'jotai';
import { Building2Icon, CheckCircle2Icon, Hash, UserCircleIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { formatMoney } from '@/lib/money';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { paidByType, paymentLabel } from '@/modules/payment/labels';
import { buyerAtom } from '@/store/order.store';
import { ExtendedCart } from './ExtendedCart';

/** What the order has been paid with so far, by type. */
const Payments = () => {
  const { config, currency } = useConfig();
  const { order } = useActiveOrder();

  const payments = order
    ? [
        { type: 'cash', amount: order.cashAmount },
        { type: 'mobile', amount: order.mobileAmount },
        ...paidByType(order.paidAmounts),
      ].filter((one) => one.amount > 0)
    : [];

  return (
    <div className="flex-auto">
      <Label className="block pb-2">Төлбөрийн төрөл:</Label>
      {payments.map((one) => (
        <div className="flex flex-auto gap-2 pb-2" key={one.type}>
          <div className="w-1/2">
            <Input readOnly value={paymentLabel(config, one.type)} />
          </div>
          <div className="w-1/2">
            <Input readOnly value={formatMoney(one.amount, currency)} />
          </div>
        </div>
      ))}
    </div>
  );
};

/** The open order's number, what is still to pay, and its total. */
const Totals = () => {
  const { currency } = useConfig();
  const { order, unpaid } = useActiveOrder();

  if (!order) return null;

  const [day, count] = order.number.split('_');

  return (
    <div className="flex flex-none flex-col gap-2 pb-1">
      <div className="flex items-center justify-between pl-12 text-slate-500">
        <span>Зөрүү дүн:</span>
        <span>{formatMoney(unpaid, currency)}</span>
      </div>
      <div className="col-span-2 flex items-center justify-between text-base font-extrabold leading-none">
        <div className="mr-2 flex items-baseline gap-0.5">
          <Hash className="h-3 w-3" strokeWidth={3} />
          <div className="font-black leading-none">{count}</div>
          <small className="text-xs font-normal leading-none">{day}</small>
        </div>
        <div>{formatMoney(order.totalAmount, currency)}</div>
      </div>
    </div>
  );
};

/**
 * The customer's screen beside the till, as the old client's: the cart, who buys, what is paid and
 * what is left, and a thank-you once it is all paid. It runs on the till's own device, whose cart
 * and open order it reads from local storage; payments come live from the hub.
 */
export const ExtendedPage = () => {
  useLiveOrders();

  const buyer = useAtomValue(buyerAtom);
  const { order, unpaid } = useActiveOrder();
  const paid = Boolean(order && order.totalAmount > 0 && unpaid === 0);

  return (
    <>
      <HeaderLayout hideUser>
        <span className="w-2/3" />
      </HeaderLayout>
      <div className="flex flex-auto items-stretch overflow-hidden px-5">
        <div className="relative flex h-full w-2/3 flex-col overflow-hidden py-4 pr-4">
          <ExtendedCart />
        </div>
        <div className="relative flex w-1/3 flex-col border-l p-4 pr-0">
          <div className="relative flex items-center gap-1">
            {buyer?.kind === 'company' ? (
              <Building2Icon className="h-5 w-5" />
            ) : (
              <UserCircleIcon className="h-5 w-5" />
            )}
            <Input readOnly value={buyer?.name ?? ''} placeholder="Хэрэглэгч сонгох" />
          </div>
          <div className="mt-2 flex flex-auto flex-col pt-2">
            <Payments />
            <Totals />
          </div>
        </div>
      </div>
      <Dialog open={paid}>
        <DialogContent>
          <div className="flex flex-col items-center gap-5 py-14">
            <CheckCircle2Icon
              className="h-20 w-20 animate-bounce text-green-500"
              strokeWidth={1.5}
            />
            <DialogTitle className="text-center text-base font-medium">
              Төлбөр амжилттай төлөгдлөө
            </DialogTitle>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
