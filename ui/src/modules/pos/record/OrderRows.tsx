import { useInfiniteQuery } from '@tanstack/react-query';
import { useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { OrderListInput } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { useOrderStatusLabels } from '@/pos/labels.ts';
import { POS_ORDER_TYPE } from './posRecords.ts';

/** The orders a tab loads at a time, as it scrolls. */
const PAGE = 30;

/** POS orders, newest first: a customer's, a company's or a deal's. Each opens on top. */
export const OrderRows = ({
  input,
  enabled = true,
}: {
  input: OrderListInput;
  enabled?: boolean;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const money = useMoney();
  const dates = useDates();
  const statuses = useOrderStatusLabels();
  const allowed = me.sees('pos_order.view');

  const orders = useInfiniteQuery({
    ...orpc.posOrders.list.infiniteOptions({
      input: (cursor) => ({ ...input, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
    enabled: allowed && enabled,
  });

  const items = orders.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <RecordRows
      denied={
        !me.loading && !allowed
          ? t('no-order-access', 'You don’t have access to POS orders.')
          : undefined
      }
      loading={me.loading || (enabled && orders.isPending)}
      error={orders.error}
      empty={!items.length}
      pages={orders}
    >
      {items.map((order) => (
        <RecordRow
          key={order.id}
          record={{ contentType: POS_ORDER_TYPE, contentId: order.id }}
          name={order.number}
          amount={money(order.totalAmount, order.currency)}
          status={`${order.posName} · ${statuses[order.status]}`}
          date={dates.date(order.paidAt ?? order.createdAt)}
        />
      ))}
    </RecordRows>
  );
};
