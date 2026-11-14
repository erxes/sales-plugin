import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Skeleton, Table } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '../../components/States.tsx';
import { useMoney, useDates } from '../../lib/format.ts';
import { nameOf, useMembers } from '../../lib/people.ts';
import type { PosOrder } from '../../lib/types.ts';
import { noCursor, useLoadMore } from '../../lib/useLoadMore.ts';
import { orpc } from '../../orpc.ts';
import { BuyerName } from '../BuyerName.tsx';
import { useOrderStatusLabels, useOrderTypeLabels } from '../labels.ts';
import type { OrderFilterState } from './useOrderFilters.ts';

const PAGE = 50;

const Row = ({ order, onOpen }: { order: PosOrder; onOpen: (id: string) => void }) => {
  const inCurrency = useMoney();
  const dates = useDates();
  const statuses = useOrderStatusLabels();
  const types = useOrderTypeLabels();
  const cashiers = useMembers([order.userId]);
  const money = (amount: number) => inCurrency(amount, order.currency);

  return (
    <Table.Row className="cursor-pointer" onClick={() => onOpen(order.id)}>
      <Table.Cell>
        <button type="button" className="font-medium" onClick={() => onOpen(order.id)}>
          {order.number}
        </button>
      </Table.Cell>
      <Table.Cell>{dates.dateTime(order.createdAt)}</Table.Cell>
      <Table.Cell>{dates.dateTime(order.paidAt)}</Table.Cell>
      <Table.Cell>
        <Badge variant="secondary">{statuses[order.status]}</Badge>
      </Table.Cell>
      <Table.Cell>{types[order.type]}</Table.Cell>
      <Table.Cell>{nameOf(order.userId ? cashiers.get(order.userId) : undefined)}</Table.Cell>
      <Table.Cell>
        <BuyerName order={order} />
      </Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{money(order.cashAmount)}</span>
      </Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{money(order.mobileAmount)}</span>
      </Table.Cell>
      <Table.Cell className="text-right">
        <span className="font-medium tabular-nums">{money(order.totalAmount)}</span>
      </Table.Cell>
    </Table.Row>
  );
};

/** The POS's orders, newest first, a page at a time as the list scrolls. */
export const OrdersTable = ({
  posId,
  filters,
  onOpen,
}: {
  posId: string;
  filters: OrderFilterState['filters'];
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');

  const query = useInfiniteQuery(
    orpc.posOrders.list.infiniteOptions({
      input: (cursor) => ({ ...filters, posId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const sentinel = useLoadMore(query);

  if (query.error) return <ErrorState error={query.error} retry={() => void query.refetch()} />;

  return (
    <div className="styled-scroll min-h-0 flex-1 overflow-auto p-3">
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head>{t('number', 'Number')}</Table.Head>
            <Table.Head>{t('taken', 'Taken')}</Table.Head>
            <Table.Head>{t('paid', 'Paid')}</Table.Head>
            <Table.Head>{t('status', 'Status')}</Table.Head>
            <Table.Head>{t('order-type', 'Order type')}</Table.Head>
            <Table.Head>{t('cashier', 'Cashier')}</Table.Head>
            <Table.Head>{t('buyer', 'Buyer')}</Table.Head>
            <Table.Head className="text-right">{t('cash', 'Cash')}</Table.Head>
            <Table.Head className="text-right">{t('card', 'Card')}</Table.Head>
            <Table.Head className="text-right">{t('total', 'Total')}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {query.data?.pages
            .flatMap((page) => page.items)
            .map((order) => (
              <Row key={order.id} order={order} onOpen={onOpen} />
            ))}
        </Table.Body>
      </Table>
      {(query.isPending || query.isFetchingNextPage) && <Skeleton className="mt-2 h-8" />}
      {query.data?.pages[0]?.items.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {t('no-orders', 'No orders')}
        </p>
      )}
      <div ref={sentinel} className="h-px" />
    </div>
  );
};
