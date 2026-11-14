import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMoney } from '../../lib/format.ts';
import type { OrderFilterState } from './useOrderFilters.ts';
import { orpc } from '../../orpc.ts';

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm font-semibold tabular-nums">{value}</dd>
  </div>
);

/** What the filtered orders add up to: count, total, and each way they were paid. */
export const OrdersSummary = ({
  posId,
  filters,
  currency,
}: {
  posId: string;
  filters: OrderFilterState['filters'];
  currency: string;
}) => {
  const inCurrency = useMoney();
  const { t } = useTranslation('sales');
  const summary = useQuery(orpc.posOrders.summary.queryOptions({ input: { ...filters, posId } }));

  if (summary.isPending) return <Skeleton className="mx-3 mt-2 h-10" />;

  if (!summary.data) return null;

  const money = (amount: number) => inCurrency(amount, currency);

  return (
    <dl
      aria-label={t('orders-summary', 'Orders summary')}
      className="flex flex-wrap gap-x-8 gap-y-2 border-b px-3 py-2"
    >
      <Stat label={t('orders', 'Orders')} value={String(summary.data.count)} />
      <Stat label={t('total', 'Total')} value={money(summary.data.totalAmount)} />
      <Stat label={t('cash', 'Cash')} value={money(summary.data.cashAmount)} />
      <Stat label={t('card', 'Card')} value={money(summary.data.mobileAmount)} />
      {summary.data.paidAmounts.map((paid) => (
        <Stat key={paid.type} label={paid.title} value={money(paid.amount)} />
      ))}
    </dl>
  );
};
