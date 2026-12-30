import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, type RecordTableColumnDef, useMoney } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, RecordCell, TextCell } from '~/components/CursorTable.tsx';
import { Member } from '~/components/Member.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { ListParams, PosOrder } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { BuyerName } from '@/pos/BuyerName.tsx';
import { useOrderStatusLabels, useOrderTypeLabels } from '@/pos/labels.ts';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';

const PAGE = 50;

const Money = ({ order, amount }: { order: PosOrder; amount: number }) => (
  <TextCell align="end">{useMoney()(amount, order.currency)}</TextCell>
);

const When = ({ date }: { date: Date | string | null }) => (
  <TextCell>{useDates().dateTime(date)}</TextCell>
);

/** Who took it; a click opens their card. */
export const Cashier = ({ userId }: { userId: string | null }) => (
  <span className="flex h-8 min-w-0 items-center px-2">{userId && <Member id={userId} />}</span>
);

const useColumns = (): RecordTableColumnDef<PosOrder>[] => {
  const { t } = useTranslation('sales');
  const statuses = useOrderStatusLabels();
  const types = useOrderTypeLabels();

  return [
    column<PosOrder>('name', t('number', 'Number'), FIELD_ICONS.number, 160, (order) => (
      <RecordCell record={{ contentType: POS_ORDER_TYPE, contentId: order.id }}>
        {order.number}
      </RecordCell>
    )),
    column<PosOrder>('taken', t('taken', 'Taken'), FIELD_ICONS.date, 170, (order) => (
      <When date={order.createdAt} />
    )),
    column<PosOrder>('paid', t('paid', 'Paid'), FIELD_ICONS.paid, 170, (order) => (
      <When date={order.paidAt} />
    )),
    column<PosOrder>('status', t('status', 'Status'), FIELD_ICONS.status, 120, (order) => (
      <span className="flex h-8 items-center px-2">
        <Badge variant="secondary">{statuses[order.status]}</Badge>
      </span>
    )),
    column<PosOrder>('type', t('order-type', 'Order type'), FIELD_ICONS.orderType, 120, (order) => (
      <TextCell>{types[order.type]}</TextCell>
    )),
    column<PosOrder>('cashier', t('cashier', 'Cashier'), FIELD_ICONS.cashier, 160, (order) => (
      <Cashier userId={order.userId} />
    )),
    column<PosOrder>('buyer', t('buyer', 'Buyer'), FIELD_ICONS.customer, 160, (order) => (
      <span className="flex h-8 min-w-0 items-center px-2">
        <BuyerName order={order} />
      </span>
    )),
    column<PosOrder>('cash', t('cash', 'Cash'), FIELD_ICONS.amount, 120, (order) => (
      <Money order={order} amount={order.cashAmount} />
    )),
    column<PosOrder>('card', t('card', 'Card'), FIELD_ICONS.amount, 120, (order) => (
      <Money order={order} amount={order.mobileAmount} />
    )),
    column<PosOrder>('total', t('total', 'Total'), FIELD_ICONS.amount, 130, (order) => (
      <Money order={order} amount={order.totalAmount} />
    )),
  ];
};

/** The POS's orders, newest first, a page at a time as the list scrolls. */
export const OrdersTable = ({
  posId,
  filters,
  filtered,
  empty,
}: {
  posId: string;
  filters: ListParams;
  filtered: boolean;
  empty: ReactNode;
}) => {
  const query = useInfiniteQuery(
    orpc.posOrders.list.infiniteOptions({
      input: (cursor) => ({ ...filters, posId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <CursorTable
      tableId="sales_pos_orders"
      columns={useColumns()}
      rows={query.data?.pages.flatMap((page) => page.items) ?? []}
      loading={query.isPending}
      error={query.error}
      retry={() => void query.refetch()}
      hasNextPage={query.hasNextPage}
      fetchNextPage={() => void query.fetchNextPage()}
      filtered={filtered}
      empty={empty}
    />
  );
};
