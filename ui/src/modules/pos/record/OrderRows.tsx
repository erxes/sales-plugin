import { useQuery } from '@tanstack/react-query';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useDates, useMoney } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { OrderListInput } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useOrderStatusLabels } from '@/pos/labels.ts';
import { POS_ORDER_TYPE } from './posRecords.ts';

/** The latest orders a tab shows; the orders page has the rest. */
const LIMIT = 30;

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
  const { open } = useOpenRecord();
  const allowed = me.sees('pos_order.view');

  const orders = useQuery({
    ...orpc.posOrders.list.queryOptions({ input: { ...input, limit: LIMIT } }),
    enabled: allowed && enabled,
  });

  const items = orders.data?.items ?? [];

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
    >
      {items.map((order) => (
        <RecordRow
          key={order.id}
          onOpen={() => open({ contentType: POS_ORDER_TYPE, contentId: order.id })}
          name={order.number}
          amount={money(order.totalAmount, order.currency)}
          status={`${order.posName} · ${statuses[order.status]}`}
          date={dates.date(order.paidAt ?? order.createdAt)}
        />
      ))}
    </RecordRows>
  );
};
