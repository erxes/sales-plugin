import { IconBuilding, IconCircleCheck, IconUserCircle } from '@tabler/icons-react';
import { Dialog, ScrollArea } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import type { ReactNode } from 'react';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { formatMoney } from '@/lib/money';
import { TillPageHeader } from '@/modules/header/TillPageHeader';
import { paidByType, paymentLabel } from '@/modules/payment/labels';
import { buyerAtom } from '@/store/order.store';
import { ExtendedCart } from './ExtendedCart';

const Line = ({ label, children }: { label: ReactNode; children: string }) => (
  <div className="flex items-center justify-between gap-4 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <span className="font-medium tabular-nums">{children}</span>
  </div>
);

const Buyer = () => {
  const buyer = useAtomValue(buyerAtom);
  const Icon = buyer?.kind === 'company' ? IconBuilding : IconUserCircle;

  return (
    <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
      <Icon className="size-5 flex-none text-muted-foreground" aria-hidden />
      {buyer ? (
        <span className="truncate font-medium">{buyer.name}</span>
      ) : (
        <span className="text-muted-foreground">Хэрэглэгч сонгоогүй</span>
      )}
    </div>
  );
};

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
    <div className="flex flex-col gap-2">
      <h2 className="text-xs font-medium text-muted-foreground">Төлбөрийн төрөл</h2>
      {payments.map((one) => (
        <Line key={one.type} label={paymentLabel(config, one.type)}>
          {formatMoney(one.amount, currency)}
        </Line>
      ))}
    </div>
  );
};

const Totals = () => {
  const { currency } = useConfig();
  const { order, unpaid } = useActiveOrder();

  if (!order) return null;

  const [day, count] = order.number.split('_');

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <Line label="Зөрүү дүн">{formatMoney(unpaid, currency)}</Line>
      <div className="flex items-end justify-between gap-4">
        <div className="flex items-baseline gap-1">
          <span className="text-xl font-semibold tabular-nums">#{count}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{day}</span>
        </div>
        <span className="text-3xl font-semibold tabular-nums">
          {formatMoney(order.totalAmount, currency)}
        </span>
      </div>
    </div>
  );
};

export const ExtendedPage = () => {
  useLiveOrders();

  const { order, unpaid } = useActiveOrder();
  const paid = Boolean(order && order.totalAmount > 0 && unpaid === 0);

  return (
    <>
      <TillPageHeader items={[]} hideUser />
      <div className="flex min-h-0 flex-auto flex-col md:flex-row">
        <ScrollArea className="min-h-0 min-w-0 flex-1">
          <div className="p-4 md:p-6">
            <ExtendedCart />
          </div>
        </ScrollArea>
        <aside className="flex flex-none flex-col gap-4 border-t p-4 md:w-96 md:gap-6 md:border-l md:border-t-0 md:p-6">
          <Buyer />
          <div className="flex-auto">
            <Payments />
          </div>
          <Totals />
        </aside>
      </div>
      <Dialog open={paid}>
        <Dialog.Content>
          <div className="flex flex-col items-center gap-5 py-14">
            <IconCircleCheck className="size-20 animate-bounce text-success" stroke={1.5} />
            <Dialog.Title>Төлбөр амжилттай төлөгдлөө</Dialog.Title>
          </div>
        </Dialog.Content>
      </Dialog>
    </>
  );
};
