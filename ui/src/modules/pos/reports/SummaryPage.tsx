import { IconCalendar, IconChartBar, IconClock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { DisplayMenu, type RecordTableColumnDef, useFormat, useListDisplay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, TextCell } from '~/components/CursorTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { PosPeriod } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { OrdersSummary, useOrdersSummary } from '@/pos/orders/OrdersSummary.tsx';
import { ReportPage, useReportInput } from './ReportPage.tsx';
import { useOrgMoney } from './useOrgMoney.ts';

const SUMMARY_DISPLAY = 'sales-pos-summary';

type Row = PosPeriod & { id: string };

const useDisplays = () => {
  const { t } = useTranslation('sales');

  return [
    { key: 'day', label: t('by-day', 'By day'), icon: IconCalendar },
    { key: 'hour', label: t('by-hour', 'By hour'), icon: IconClock },
  ] as const;
};

/** A day reads as its date; an hour as its date and `HH:00`. */
const usePeriodLabel = () => {
  const format = useFormat();

  return (period: string) => {
    const [day = period, hour] = period.split(' ');
    const date = format.date(`${day}T00:00:00`);

    return hour === undefined ? date : `${date} ${hour}:00`;
  };
};

const useColumns = (types: Record<string, string>): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const money = useOrgMoney();
  const label = usePeriodLabel();

  const amount = (id: string, title: string, value: (row: Row) => number) =>
    column<Row>(id, title, FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">{money(value(row))}</TextCell>
    ));

  return [
    column<Row>('name', t('period', 'Period'), FIELD_ICONS.date, 180, (row) => (
      <TextCell>{label(row.period)}</TextCell>
    )),
    column<Row>('count', t('orders', 'Orders'), FIELD_ICONS.number, 100, (row) => (
      <TextCell align="end">{format.number(row.count)}</TextCell>
    )),
    amount('total', t('total', 'Total'), (row) => row.totalAmount),
    amount('cash', t('cash', 'Cash'), (row) => row.cashAmount),
    amount('card', t('card', 'Card'), (row) => row.mobileAmount),
    ...Object.entries(types).map(([type, title]) =>
      amount(`paid-${type}`, title, (row) => row.paidAmounts[type] ?? 0),
    ),
  ];
};

/**
 * `/sales/pos/:posId/summary`: the paid orders summed per day or hour of
 * payment, a column for each payment type, and the whole under the table.
 */
export const SummaryPage = () => {
  const { t } = useTranslation('sales');
  const { posId, filters, filtered } = useReportInput();
  const displays = useDisplays();
  const [display] = useListDisplay(SUMMARY_DISPLAY, displays);
  const period = display === 'hour' ? 'hour' : 'day';

  const query = useQuery(
    orpc.posOrders.summaryByPeriod.queryOptions({ input: { ...filters, posId, period } }),
  );

  const totals = useOrdersSummary(posId, { ...filters, paid: true });
  const currency = useOrgCurrency();
  const columns = useColumns(query.data?.types ?? {});

  return (
    <ReportPage
      page={t('summary', 'Summary')}
      list="sales-pos-summary"
      totalCount={totals.data?.count}
      display={<DisplayMenu list={SUMMARY_DISPLAY} displays={displays} />}
    >
      <CursorTable
        tableId={`sales_pos_summary_${period}`}
        columns={columns}
        rows={query.data?.periods.map((row) => ({ ...row, id: row.period })) ?? []}
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        filtered={filtered}
        empty={
          <EmptyState
            icon={<IconChartBar />}
            title={t('no-paid-orders', 'No paid orders yet')}
            description={t(
              'no-paid-orders-hint',
              'Paid orders add up here by the day or hour they were paid.',
            )}
          />
        }
      />
      {currency && totals.data && <OrdersSummary summary={totals.data} currency={currency} />}
    </ReportPage>
  );
};
