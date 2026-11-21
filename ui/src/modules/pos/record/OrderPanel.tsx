import { useQuery } from '@tanstack/react-query';
import { Badge, PanelSection, Skeleton, Spinner, type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { ErrorState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { PosOrderDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { BuyerName } from '@/pos/BuyerName.tsx';
import { useOrderStatusLabels, useOrderTypeLabels } from '@/pos/labels.ts';
import { OrderLines } from '@/pos/orders/OrderLines.tsx';
import { OrderPayments } from '@/pos/orders/OrderPayments.tsx';
import { useOrder } from './posRecords.ts';

/** The panel header's title: the order's number and status. */
export const OrderTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const statuses = useOrderStatusLabels();
  const order = useOrder(contentId);

  if (order.isPending) return <Skeleton className="h-4 w-32" />;

  if (!order.data) return <span className="truncate">{order.error?.message}</span>;

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">
        {t('order-number', 'Order {{number}}', { number: order.data.number })}
      </span>
      <Badge variant="secondary">{statuses[order.data.status]}</Badge>
    </span>
  );
};

/** A slot's body once the order has loaded. */
const WithOrder = ({
  contentId,
  children,
}: {
  contentId: string;
  children: (order: PosOrderDetail) => ReactNode;
}) => {
  const order = useOrder(contentId);

  if (order.error) return <ErrorState error={order.error} retry={() => void order.refetch()} />;

  if (!order.data) return <Spinner area="lg" />;

  return children(order.data);
};

const Properties = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const types = useOrderTypeLabels();
  const cashiers = useMembers([order.userId]);
  const dates = useDates();

  return (
    <>
      <Row icon={FIELD_ICONS.pipeline} label={t('pos', 'POS')}>
        {order.posName}
      </Row>
      <Row icon={FIELD_ICONS.orderType} label={t('order-type', 'Order type')}>
        {types[order.type]}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('taken', 'Taken')}>
        {dates.dateTime(order.createdAt)}
      </Row>
      <Row icon={FIELD_ICONS.paid} label={t('paid', 'Paid')}>
        {order.paidAt ? dates.dateTime(order.paidAt) : t('unpaid', 'Unpaid')}
      </Row>
      <Row icon={FIELD_ICONS.cashier} label={t('cashier', 'Cashier')}>
        {nameOf(order.userId ? cashiers.get(order.userId) : undefined)}
      </Row>
      <Row icon={FIELD_ICONS.customer} label={t('buyer', 'Buyer')}>
        <BuyerName order={order} />
      </Row>
      {order.slotCode && (
        <Row icon={FIELD_ICONS.table} label={t('table', 'Table')}>
          {order.slotCode}
        </Row>
      )}
      {order.origin && (
        <Row icon={FIELD_ICONS.origin} label={t('origin', 'Origin')}>
          {order.origin}
        </Row>
      )}
      {order.description && (
        <Row icon={FIELD_ICONS.description} label={t('description', 'Description')}>
          {order.description}
        </Row>
      )}
      <Row icon={FIELD_ICONS.billType} label={t('accounting-response', 'Accounting response')}>
        {order.accountingResponse || '-'}
      </Row>
    </>
  );
};

/** The Detail tab: where and when the order was taken, who bought it, and its lines. */
export const OrderDetail = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');

  return (
    <WithOrder contentId={contentId}>
      {(order) => (
        <>
          <PanelSection title={t('order', 'Order')}>
            <Properties order={order} />
          </PanelSection>
          <div className="p-3">
            <OrderLines order={order} />
          </div>
        </>
      )}
    </WithOrder>
  );
};

/** Payments: how the order was paid, with its POS's payment types; changed here when allowed. */
export const OrderPaymentsTab = ({ contentId }: TRecordSlotProps) => {
  const order = useOrder(contentId);

  const pos = useQuery({
    ...orpc.pos.get.queryOptions({ input: { id: order.data?.posId ?? '' } }),
    enabled: Boolean(order.data),
  });

  return (
    <WithOrder contentId={contentId}>
      {(loaded) => (
        <div className="p-3">
          <OrderPayments
            key={loaded.updatedAt.toString()}
            order={loaded}
            paymentTypes={pos.data?.paymentTypes ?? []}
          />
        </div>
      )}
    </WithOrder>
  );
};
