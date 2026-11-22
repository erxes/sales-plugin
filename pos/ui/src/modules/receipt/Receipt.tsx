import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { paidByType, paymentLabel } from '@/modules/payment/labels';

const stamp = (date: Date | null) =>
  date
    ? `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    : '';

const Field = ({ text, value }: { text: string; value: string }) => (
  <div className="receipt-print__row flex items-center justify-between">
    <p>{text}</p>
    <p className="receipt-print__value tabular-nums">{value}</p>
  </div>
);

/** The receipt's head: the shop, the date and the order's number. */
const Header = ({ order }: { order: Order }) => {
  const { config, user } = useConfig();
  const { receiptIcon } = config.pos.uiOptions;

  return (
    <>
      <header className="flex items-center justify-center border-b border-black/15 pb-2">
        {receiptIcon && (
          <img src={receiptIcon} alt="" className="h-10 max-w-[100px] object-contain" />
        )}
        <p className="receipt-print__title pl-2">{config.pos.name}</p>
      </header>
      <div className="receipt-print__section receipt-print__section--flush space-y-1">
        <div className="receipt-print__row grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="flex min-w-0 items-start gap-1">
            <p className="font-semibold">Огноо:</p>
            <p className="min-w-0">{stamp(order.paidAt ?? order.createdAt)}</p>
          </div>
          <div className="whitespace-nowrap font-semibold tabular-nums">
            №: {order.number.split('_')[1]}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <div>Ажилтан:</div>
          <span>{user.fullName ?? user.email}</span>
        </div>
        {order.billType === 'company' && (
          <div className="flex items-center gap-1">
            <div>Байгууллага:</div>
            <span>{order.registerNumber}</span>
            {order.companyName && <span className="font-semibold">{order.companyName}</span>}
          </div>
        )}
      </div>
    </>
  );
};

const Lines = ({ order }: { order: Order }) => {
  const { currency } = useConfig();

  return (
    <div className="receipt-print__section text-[11px]">
      {order.items.map((item) => (
        <div key={item.id} className="receipt-print__row">
          <p className="font-semibold">{item.name}</p>
          <div className="flex justify-between tabular-nums">
            <span>
              {item.quantity} x {formatMoney(item.unitPrice, currency)}
            </span>
            <span>
              {formatMoney(Math.round(item.quantity * item.unitPrice) - item.discount, currency)}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
};

const Amounts = ({ order }: { order: Order }) => {
  const { config, currency } = useConfig();
  const money = (amount: number) => formatMoney(amount, currency);
  const discount = order.items.reduce((sum, item) => sum + item.discount, 0);

  return (
    <div className="receipt-print__section font-base text-[11px]">
      <div className="receipt-print__row flex items-center justify-between font-semibold">
        <p>Нийт үнэ</p>
        <p className="receipt-print__value tabular-nums">{money(order.totalAmount)}</p>
      </div>
      {discount > 0 && <Field text="Хөнгөлөлт" value={money(discount)} />}
      {order.cashAmount > 0 && <Field text="Бэлнээр" value={money(order.cashAmount)} />}
      {order.mobileAmount > 0 && <Field text="Мобайл" value={money(order.mobileAmount)} />}
      {paidByType(order.paidAmounts).map((paid) => (
        <Field key={paid.type} text={paymentLabel(config, paid.type)} value={money(paid.amount)} />
      ))}
    </div>
  );
};

/** What a printout holds: the sale's receipt, the kitchen's ticket, or the bill before paying. */
export type ReceiptKind = 'ebarimt' | 'kitchen' | 'customer';

const KitchenLines = ({ order }: { order: Order }) => (
  <div className="receipt-print__section text-sm">
    {order.items
      .filter((item) => !item.isPackage)
      .map((item) => (
        <div key={item.id} className="flex justify-between font-semibold">
          <span>
            {item.name}
            {item.isTake && ' (авч явах)'}
          </span>
          <span>x{item.quantity}</span>
        </div>
      ))}
    {order.description && <p className="pt-2">{order.description}</p>}
  </div>
);

const ReceiptContent = ({ order, kind }: { order: Order; kind: ReceiptKind }) => (
  <div className="receipt-print space-y-2">
    <Header order={order} />
    {kind === 'kitchen' ? (
      <KitchenLines order={order} />
    ) : (
      <>
        <Lines order={order} />
        <Amounts order={order} />
      </>
    )}
    {kind === 'ebarimt' && (
      <footer className="receipt-print__section text-center text-[11px]">Баярлалаа!</footer>
    )}
  </div>
);

/**
 * Prints an order's receipt without leaving the page: it shows only in print (`print-portal`),
 * the print dialog opens once the order is loaded, and `onDone` runs when it closes.
 */
export const PrintReceipt = ({
  orderId,
  kind,
  onDone,
}: {
  orderId: string;
  kind: ReceiptKind;
  onDone: () => void;
}) => {
  const { data: order } = useQuery(orpc.orders.detail.queryOptions({ input: { id: orderId } }));
  const done = useEffectEvent(onDone);
  const printed = useRef(false);

  useEffect(() => {
    if (!order || printed.current) return;

    printed.current = true;

    // print() returns once its dialog closes.
    window.print();
    done();
  }, [order]);

  return order
    ? createPortal(
        <div className="print-portal">
          <ReceiptContent order={order} kind={kind} />
        </div>,
        document.body,
      )
    : null;
};

/** A receipt as a page of its own (`/reciept/ebarimt?id=`), to print again by hand. */
export const ReceiptPage = ({ kind }: { kind: 'ebarimt' | 'progress' }) => {
  const [params] = useSearchParams();
  const id = params.get('id') ?? '';

  const { data: order } = useQuery({
    ...orpc.orders.detail.queryOptions({ input: { id } }),
    enabled: Boolean(id),
  });

  if (!order) return null;

  return (
    <>
      <ReceiptContent
        order={order}
        kind={kind === 'ebarimt' ? 'ebarimt' : params.has('customer') ? 'customer' : 'kitchen'}
      />
      <Button
        onClick={() => window.print()}
        className="px-6 text-xs print:hidden w-full"
        variant="secondary"
      >
        хэвлэх
      </Button>
    </>
  );
};
