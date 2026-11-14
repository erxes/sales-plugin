import { useQuery } from '@tanstack/react-query';
import { Badge, Sheet } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState, Loading } from '../../components/States.tsx';
import { nameOf, useMembers } from '../../lib/people.ts';
import type { PaymentType, PosOrderDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { BuyerName } from '../BuyerName.tsx';
import { formatDateTime } from '../../lib/format.ts';
import { useOrderStatusLabels, useOrderTypeLabels } from '../labels.ts';
import { OrderLines } from './OrderLines.tsx';
import { OrderPayments } from './OrderPayments.tsx';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[8rem_1fr] gap-2 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0">{children}</dd>
  </div>
);

const Properties = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const types = useOrderTypeLabels();
  const cashiers = useMembers([order.userId]);

  return (
    <dl className="flex flex-col gap-1.5">
      <Row label={t('order-type', 'Order type')}>{types[order.type]}</Row>
      <Row label={t('taken', 'Taken')}>{formatDateTime(order.createdAt)}</Row>
      <Row label={t('paid', 'Paid')}>
        {order.paidAt ? formatDateTime(order.paidAt) : t('unpaid', 'Unpaid')}
      </Row>
      <Row label={t('cashier', 'Cashier')}>
        {nameOf(order.userId ? cashiers.get(order.userId) : undefined)}
      </Row>
      <Row label={t('buyer', 'Buyer')}>
        <BuyerName order={order} />
      </Row>
      {order.slotCode && <Row label={t('table', 'Table')}>{order.slotCode}</Row>}
      {order.origin && <Row label={t('origin', 'Origin')}>{order.origin}</Row>}
      {order.description && <Row label={t('description', 'Description')}>{order.description}</Row>}
    </dl>
  );
};

const Body = ({ order, paymentTypes }: { order: PosOrderDetail; paymentTypes: PaymentType[] }) => {
  const { t } = useTranslation('sales');
  const statuses = useOrderStatusLabels();

  return (
    <>
      <Sheet.Header>
        <Sheet.Title className="flex min-w-0 flex-1 items-center gap-2">
          {t('order-number', 'Order {{number}}', { number: order.number })}
          <Badge variant="secondary">{statuses[order.status]}</Badge>
        </Sheet.Title>
        <Sheet.Description className="sr-only">{order.posName}</Sheet.Description>
        <Sheet.Close />
      </Sheet.Header>
      <Sheet.Content className="styled-scroll flex min-h-0 flex-col gap-6 overflow-y-auto">
        <Properties order={order} />
        <OrderLines order={order} />
        <OrderPayments key={order.updatedAt.toString()} order={order} paymentTypes={paymentTypes} />
      </Sheet.Content>
    </>
  );
};

/** The order opened from the list (`?order=<id>`): its lines, payments and buyer. */
export const OrderSheet = ({
  id,
  paymentTypes,
  onClose,
}: {
  id: string;
  paymentTypes: PaymentType[];
  onClose: () => void;
}) => {
  const order = useQuery(orpc.posOrders.get.queryOptions({ input: { id } }));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="xl">
        {order.error && <ErrorState error={order.error} retry={() => void order.refetch()} />}
        {order.isPending && <Loading />}
        {order.data && <Body order={order.data} paymentTypes={paymentTypes} />}
      </Sheet.View>
    </Sheet>
  );
};
