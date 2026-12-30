import { IconTruckDelivery } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, type RecordTableColumnDef, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, RecordCell, TextCell } from '~/components/CursorTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { PapaDeliveryRow as Row } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { usePapaStatusLabels } from './labels.ts';

const PAGE = 50;

const Joined = ({ parts }: { parts: (string | null)[] }) => (
  <TextCell>{parts.filter(Boolean).join(' · ')}</TextCell>
);

const When = ({ date }: { date: Date | string | null }) => (
  <TextCell>{useDates().dateTime(date)}</TextCell>
);

/** When it ended without delivering, and why if staff said. */
const Ended = ({ row }: { row: Row }) => {
  const dates = useDates();

  return <Joined parts={[row.closedAt ? dates.dateTime(row.closedAt) : null, row.cancelReason]} />;
};

const Amount = ({ value }: { value: number | null }) => {
  const money = useMoney();

  return <TextCell align="end">{value === null ? '' : money(value, 'MNT')}</TextCell>;
};

const useColumns = (): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('sales');
  const statuses = usePapaStatusLabels();

  return [
    column<Row>('name', t('number', 'Number'), FIELD_ICONS.number, 140, (row) => (
      <RecordCell record={{ contentType: POS_ORDER_TYPE, contentId: row.orderId }}>
        {row.orderNumber}
      </RecordCell>
    )),
    column<Row>('sent', t('papa-sent', 'Sent'), FIELD_ICONS.date, 160, (row) => (
      <When date={row.sentAt} />
    )),
    column<Row>('status', t('status', 'Status'), FIELD_ICONS.status, 170, (row) => (
      <span className="flex h-8 items-center px-2">
        <Badge variant="secondary">{statuses[row.status] ?? row.status}</Badge>
      </span>
    )),
    column<Row>('code', t('papa-code', 'Papa code'), FIELD_ICONS.number, 110, (row) => (
      <TextCell>{row.code}</TextCell>
    )),
    column<Row>('to', t('papa-to', 'To'), FIELD_ICONS.branch, 220, (row) => (
      <TextCell>{row.toAddress}</TextCell>
    )),
    column<Row>('receiver', t('papa-receiver', 'Receiver'), FIELD_ICONS.customer, 180, (row) => (
      <Joined parts={[row.receiverName, row.receiverPhone]} />
    )),
    column<Row>('driver', t('papa-driver', 'Driver'), FIELD_ICONS.customer, 180, (row) => (
      <Joined parts={[row.driverName, row.driverPhone]} />
    )),
    column<Row>('paid', t('papa-order-paid', 'Payment'), FIELD_ICONS.paid, 160, (row) => (
      <When date={row.orderPaidAt} />
    )),
    column<Row>('buyerFee', t('papa-buyer-fee', 'Delivery fee'), FIELD_ICONS.amount, 120, (row) => (
      <Amount value={row.buyerFee} />
    )),
    column<Row>('price', t('papa-fee', 'Papa fee'), FIELD_ICONS.amount, 120, (row) => (
      <Amount value={row.price} />
    )),
    column<Row>('papaPaid', t('papa-fee-paid', 'Papa fee paid'), FIELD_ICONS.paid, 120, (row) => (
      <TextCell>{row.isPaid && row.deliveredAt ? t('papa-fee-yes', 'Paid') : ''}</TextCell>
    )),
    column<Row>('delivered', t('papa-delivered', 'Delivered'), FIELD_ICONS.date, 160, (row) => (
      <When date={row.deliveredAt} />
    )),
    column<Row>('ended', t('papa-closed', 'Ended'), FIELD_ICONS.date, 220, (row) => (
      <Ended row={row} />
    )),
  ];
};

/** Each delivery the POS sent to Papa, newest first; the number opens the order. */
export const DeliveryList = ({ posId }: { posId: string }) => {
  const { t } = useTranslation('sales');

  const query = useInfiniteQuery(
    orpc.papa.list.infiniteOptions({
      input: (cursor) => ({ posId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <CursorTable
      tableId="sales_papa_delivery_list"
      columns={useColumns()}
      rows={query.data?.pages.flatMap((page) => page.items) ?? []}
      loading={query.isPending}
      error={query.error}
      retry={() => void query.refetch()}
      hasNextPage={query.hasNextPage}
      fetchNextPage={() => void query.fetchNextPage()}
      filtered={false}
      empty={
        <EmptyState
          icon={<IconTruckDelivery />}
          title={t('papa-no-deliveries', 'No Papa deliveries yet')}
          description={t('papa-no-list-hint', 'Each order sent to Papa shows here, newest first.')}
        />
      }
    />
  );
};
