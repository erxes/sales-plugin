import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Order, Receipt } from '@/lib/types';
import { paidByType, paymentLabel } from '@/modules/payment/labels';
import { EbarimtBlock } from './EbarimtBlock';
import { PrintPortal } from './PrintPortal';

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

/** The pricing plans that priced a line or gave it free, as the receipt names them. */
const planNamesOf = (item: Order['items'][number]) =>
  item.discounts
    .flatMap((part) => (part.kind === 'pricing' && part.title ? [part.title] : []))
    .join(' + ');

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
          {planNamesOf(item) && <p className="text-[10px]">{planNamesOf(item)}</p>}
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

/** The kitchen's lines; `onlyNew` leaves out those a ticket already carried. */
const KitchenLines = ({ order, onlyNew }: { order: Order; onlyNew?: boolean }) => (
  <div className="receipt-print__section text-sm">
    {order.items
      .filter((item) => !item.isPackage && !(onlyNew && item.status === 'done'))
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

const ReceiptContent = ({
  order,
  kind,
  onlyNew,
  receipts,
}: {
  order: Order;
  kind: ReceiptKind;
  onlyNew?: boolean;
  receipts?: Receipt[];
}) => (
  <div className="receipt-print space-y-2">
    <Header order={order} />
    {kind === 'kitchen' ? (
      <KitchenLines order={order} onlyNew={onlyNew} />
    ) : (
      <>
        <Lines order={order} />
        <Amounts order={order} />
      </>
    )}
    {kind === 'ebarimt' && (
      <>
        <EbarimtBlock order={order} receipts={receipts} />
        <footer className="receipt-print__section text-center text-[11px]">Баярлалаа!</footer>
      </>
    )}
  </div>
);

/** The order's eBarimt receipts, for the sale's printout only. */
const useOrderReceipts = (orderId: string, enabled: boolean) =>
  useQuery({ ...orpc.receipts.ofOrder.queryOptions({ input: { orderId } }), enabled });

/**
 * Prints an order's receipt without leaving the page, once the order is loaded; a kitchen ticket
 * `onlyNew` carries only the lines no ticket carried before.
 */
export const PrintReceipt = ({
  orderId,
  kind,
  onlyNew,
  onDone,
}: {
  orderId: string;
  kind: ReceiptKind;
  onlyNew?: boolean;
  onDone: () => void;
}) => {
  const { data: order } = useQuery(orpc.orders.detail.queryOptions({ input: { id: orderId } }));
  const { data: receipts } = useOrderReceipts(orderId, kind === 'ebarimt');

  // The sale's receipt prints once its eBarimt receipts are here too.
  return order && (receipts || kind !== 'ebarimt') ? (
    <PrintPortal onDone={onDone}>
      <ReceiptContent order={order} kind={kind} onlyNew={onlyNew} receipts={receipts} />
    </PrintPortal>
  ) : null;
};

/** A receipt as a page of its own (`/reciept/ebarimt?id=`), to print again by hand. */
export const ReceiptPage = ({ kind }: { kind: 'ebarimt' | 'progress' }) => {
  const [params] = useSearchParams();
  const id = params.get('id') ?? '';

  const { data: order } = useQuery({
    ...orpc.orders.detail.queryOptions({ input: { id } }),
    enabled: Boolean(id),
  });

  const { data: receipts } = useOrderReceipts(id, kind === 'ebarimt' && Boolean(id));

  if (!order) return null;

  return (
    <>
      <ReceiptContent
        receipts={receipts}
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
