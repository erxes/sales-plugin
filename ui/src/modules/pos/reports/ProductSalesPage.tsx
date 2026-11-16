import { IconPackage } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type RecordTableColumnDef, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, TextCell } from '~/components/CursorTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { PosProductSale as Sale } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { nextOffset, PAGE, rowsOf } from './offsetPages.ts';
import { ReportPage, useReportInput } from './ReportPage.tsx';
import { useOrgMoney } from './useOrgMoney.ts';

type Row = Sale & { id: string };

/** The day in hour columns, as the old report had it: before 10, each hour, from 22. */
const HOURS = [
  { id: 'early', from: 0, to: 9 },
  ...Array.from({ length: 12 }, (_, at) => ({ id: `h${at + 10}`, from: at + 10, to: at + 10 })),
  { id: 'late', from: 22, to: 23 },
];

const soldIn = (sale: Sale, from: number, to: number) =>
  Object.entries(sale.byHour)
    .filter(([hour]) => Number(hour) >= from && Number(hour) <= to)
    .reduce((sum, [, quantity]) => sum + quantity, 0);

const useColumns = (): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const amount = useOrgMoney();

  return [
    column<Row>('name', t('product', 'Product'), FIELD_ICONS.product, 220, (sale) => (
      <TextCell>{sale.name}</TextCell>
    )),
    column<Row>('code', t('code', 'Code'), FIELD_ICONS.number, 110, (sale) => (
      <TextCell>{sale.code}</TextCell>
    )),
    column<Row>('unit', t('unit', 'Unit'), FIELD_ICONS.labels, 80, (sale) => (
      <TextCell>{sale.unit}</TextCell>
    )),
    ...HOURS.map(({ id, from, to }) =>
      column<Row>(
        id,
        from === 0
          ? t('before-hour', 'Before {{hour}}', { hour: 10 })
          : to === 23
            ? t('from-hour', 'From {{hour}}', { hour: from })
            : `${from}:00`,
        FIELD_ICONS.date,
        90,
        (sale) => <TextCell align="end">{format.number(soldIn(sale, from, to))}</TextCell>,
      ),
    ),
    column<Row>('quantity', t('quantity', 'Quantity'), FIELD_ICONS.number, 100, (sale) => (
      <TextCell align="end">{format.number(sale.quantity)}</TextCell>
    )),
    column<Row>('amount', t('amount', 'Amount'), FIELD_ICONS.amount, 140, (sale) => (
      <TextCell align="end">{amount(sale.amount)}</TextCell>
    )),
  ];
};

/**
 * `/sales/pos/:posId/products`: what each product sold in the filtered orders,
 * by hour of the day, best sellers first. The search finds a product by name or code.
 */
export const ProductSalesPage = () => {
  const { t } = useTranslation('sales');
  const { posId, filters, filtered } = useReportInput();
  const { search: productSearch, ...orderFilters } = filters;

  const query = useInfiniteQuery(
    orpc.posOrders.products.infiniteOptions({
      input: (offset: number) => ({ ...orderFilters, productSearch, posId, limit: PAGE, offset }),
      initialPageParam: 0,
      getNextPageParam: nextOffset,
    }),
  );

  const { rows, totalCount } = rowsOf(query.data);

  return (
    <ReportPage
      page={t('product-sales', 'Product sales')}
      list="sales-pos-products"
      totalCount={totalCount}
    >
      <CursorTable
        tableId="sales_pos_products"
        columns={useColumns()}
        rows={rows.map((sale) => ({ ...sale, id: sale.productId }))}
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        fetchNextPage={() => void query.fetchNextPage()}
        filtered={filtered}
        empty={
          <EmptyState
            icon={<IconPackage />}
            title={t('no-product-sales', 'Nothing sold yet')}
            description={t(
              'no-product-sales-hint',
              'Each product the POS sells shows here with its quantity by hour.',
            )}
          />
        }
      />
    </ReportPage>
  );
};
