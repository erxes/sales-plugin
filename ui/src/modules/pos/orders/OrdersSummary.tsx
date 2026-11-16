import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useMoney } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import type { ListParams } from '~/lib/types.ts';

/** What the filtered orders add up to: count, total, and each way they were paid. */
export const useOrdersSummary = (posId: string, filters: ListParams & { paid?: boolean }) =>
  useQuery(orpc.posOrders.summary.queryOptions({ input: { ...filters, posId } }));

type Summary = NonNullable<ReturnType<typeof useOrdersSummary>['data']>;

/**
 * The sums in one line under the list (the count is in the filter bar):
 * nothing but the filter bar sits above a list.
 */
export const OrdersSummary = ({ summary, currency }: { summary: Summary; currency: string }) => {
  const inCurrency = useMoney();
  const { t } = useTranslation('sales');
  const money = (amount: number) => inCurrency(amount, currency);

  const parts = [
    { label: t('total', 'Total'), amount: summary.totalAmount },
    { label: t('cash', 'Cash'), amount: summary.cashAmount },
    { label: t('card', 'Card'), amount: summary.mobileAmount },
    ...summary.paidAmounts.map((paid) => ({ label: paid.title, amount: paid.amount })),
  ];

  return (
    <dl
      aria-label={t('orders-summary', 'Orders summary')}
      className="flex shrink-0 flex-wrap gap-x-6 gap-y-1 border-t px-3 py-2 text-xs"
    >
      {parts.map(({ label, amount }) => (
        <div key={label} className="flex gap-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium tabular-nums">{money(amount)}</dd>
        </div>
      ))}
    </dl>
  );
};
