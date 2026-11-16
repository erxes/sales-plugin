import { IconUsers } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type RecordTableColumnDef, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, TextCell } from '~/components/CursorTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { PosBuyerOrders } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { BuyerName } from '@/pos/BuyerName.tsx';
import { nextOffset, PAGE, rowsOf } from './offsetPages.ts';
import { ReportPage, useReportInput } from './ReportPage.tsx';
import { useOrgMoney } from './useOrgMoney.ts';

type Row = PosBuyerOrders & { id: string };

const useBuyerTypeLabels = (): Record<NonNullable<Row['buyerType']>, string> => {
  const { t } = useTranslation('sales');

  return {
    customer: t('customer', 'Customer'),
    company: t('company', 'Company'),
    user: t('team-member', 'Team member'),
  };
};

const useColumns = (): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const dates = useDates();
  const money = useOrgMoney();
  const types = useBuyerTypeLabels();

  return [
    column<Row>('name', t('buyer', 'Buyer'), FIELD_ICONS.customer, 220, (row) => (
      <span className="flex h-8 min-w-0 items-center px-2">
        <BuyerName order={row} />
      </span>
    )),
    column<Row>('type', t('buyer-type', 'Buyer type'), FIELD_ICONS.labels, 130, (row) => (
      <TextCell>{row.buyerType ? types[row.buyerType] : ''}</TextCell>
    )),
    column<Row>('orders', t('orders', 'Orders'), FIELD_ICONS.number, 100, (row) => (
      <TextCell align="end">{format.number(row.orders)}</TextCell>
    )),
    column<Row>('total', t('total', 'Total'), FIELD_ICONS.amount, 150, (row) => (
      <TextCell align="end">{money(row.totalAmount)}</TextCell>
    )),
    column<Row>('last', t('last-order', 'Last order'), FIELD_ICONS.date, 170, (row) => (
      <TextCell>{dates.dateTime(row.lastOrderAt)}</TextCell>
    )),
  ];
};

/**
 * `/sales/pos/:posId/buyers`: how many of the filtered orders each customer,
 * company or team member bought and for how much, latest buyers first.
 */
export const BuyersPage = () => {
  const { t } = useTranslation('sales');
  const { posId, filters, filtered } = useReportInput();

  const query = useInfiniteQuery(
    orpc.posOrders.byBuyer.infiniteOptions({
      input: (offset: number) => ({ ...filters, posId, limit: PAGE, offset }),
      initialPageParam: 0,
      getNextPageParam: nextOffset,
    }),
  );

  const { rows, totalCount } = rowsOf(query.data);

  return (
    <ReportPage page={t('buyers', 'Buyers')} list="sales-pos-buyers" totalCount={totalCount}>
      <CursorTable
        tableId="sales_pos_buyers"
        columns={useColumns()}
        rows={rows.map((row) => ({ ...row, id: `${row.buyerType}:${row.buyerId}` }))}
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        fetchNextPage={() => void query.fetchNextPage()}
        filtered={filtered}
        empty={
          <EmptyState
            icon={<IconUsers />}
            title={t('no-buyers', 'No buyers yet')}
            description={t(
              'no-buyers-hint',
              'Orders with a customer, company or team member as the buyer add up here.',
            )}
          />
        }
      />
    </ReportPage>
  );
};
