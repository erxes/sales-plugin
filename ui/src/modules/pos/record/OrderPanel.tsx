import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  PanelSection,
  RecordFacts,
  Skeleton,
  Spinner,
  type TRecordSlotProps,
  useMoney,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { Member } from '~/components/Member.tsx';
import { ErrorState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { PosOrderDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { BuyerName } from '@/pos/BuyerName.tsx';
import { useOrderStatusLabels, useOrderTypeLabels } from '@/pos/labels.ts';
import { OrderLines } from '@/pos/orders/OrderLines.tsx';
import { OrderPayments } from '@/pos/orders/OrderPayments.tsx';
import { useOrder } from './posRecords.ts';

/** The heading: the order's number. */
export const OrderTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const order = useOrder(contentId);

  if (order.isPending) return <Skeleton className="h-6 w-32" />;

  if (!order.data) return order.error?.message;

  return t('order-number', 'Order {{number}}', { number: order.data.number });
};

/** Under the number: the order's status and who bought it, one click away. */
export const OrderSubtitle = ({ contentId }: TRecordSlotProps) => {
  const statuses = useOrderStatusLabels();
  const { data: order } = useOrder(contentId);

  if (!order) return null;

  return (
    <>
      <Badge variant="secondary">{statuses[order.status]}</Badge>
      <BuyerName order={order} />
    </>
  );
};

/** What it came to and whether it is paid. */
export const OrderSummary = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const dates = useDates();
  const { data: order } = useOrder(contentId);

  if (!order) return null;

  return (
    <RecordFacts
      facts={[
        { label: t('total', 'Total'), value: money(order.totalAmount, order.currency) },
        order.paidAt
          ? { label: t('paid', 'Paid'), value: dates.dateTime(order.paidAt) }
          : {
              label: t('papa-order-paid', 'Payment'),
              value: t('unpaid', 'Unpaid'),
              tone: 'warning',
            },
      ]}
    />
  );
};

/** Where, when and by whom the order was taken. */
const Properties = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const types = useOrderTypeLabels();
  const dates = useDates();

  return (
    <PanelSection title={t('order', 'Order')}>
      <Row icon={FIELD_ICONS.pipeline} label={t('pos', 'POS')}>
        {order.posName}
      </Row>
      <Row icon={FIELD_ICONS.orderType} label={t('order-type', 'Order type')}>
        {types[order.type]}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('taken', 'Taken')}>
        {dates.dateTime(order.createdAt)}
      </Row>
      <Row icon={FIELD_ICONS.cashier} label={t('cashier', 'Cashier')}>
        {order.userId && <Member id={order.userId} />}
      </Row>
      <Row icon={FIELD_ICONS.table} label={t('table', 'Table')}>
        {order.slotCode}
      </Row>
      <Row icon={FIELD_ICONS.origin} label={t('origin', 'Origin')}>
        {order.origin}
      </Row>
      <Row icon={FIELD_ICONS.description} label={t('description', 'Description')}>
        {order.description}
      </Row>
      <Row icon={FIELD_ICONS.billType} label={t('accounting-response', 'Accounting response')}>
        {order.accountingResponse}
      </Row>
    </PanelSection>
  );
};

/** The Detail tab: what was sold, how it was paid, and where and when it was taken. */
export const OrderDetail = ({ contentId }: TRecordSlotProps) => {
  const order = useOrder(contentId);

  const pos = useQuery({
    ...orpc.pos.get.queryOptions({ input: { id: order.data?.posId ?? '' } }),
    enabled: Boolean(order.data),
  });

  if (order.error) return <ErrorState error={order.error} retry={() => void order.refetch()} />;

  if (!order.data) return <Spinner area="lg" />;

  return (
    <>
      <OrderLines order={order.data} />
      <OrderPayments
        key={order.data.updatedAt.toString()}
        order={order.data}
        paymentTypes={pos.data?.paymentTypes ?? []}
      />
      <Properties order={order.data} />
    </>
  );
};
