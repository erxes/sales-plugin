import { IconListDetails } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, type RecordTableColumnDef, useFormat, useMoney, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { PosSoldLine } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { BuyerName } from '@/pos/BuyerName.tsx';
import { useOrderStatusLabels, useOrderTypeLabels } from '@/pos/labels.ts';
import { Cashier } from '@/pos/orders/OrdersTable.tsx';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { nextOffset, PAGE, rowsOf } from './offsetPages.ts';
import { ReportPage, useReportInput } from './ReportPage.tsx';

const Money = ({ line, amount }: { line: PosSoldLine; amount: number }) => (
  <TextCell align="end">{useMoney()(amount, line.currency)}</TextCell>
);

const useColumns = (): RecordTableColumnDef<PosSoldLine>[] => {
  const { t } = useTranslation('sales');
  const { open } = useOpenRecord();
  const format = useFormat();
  const dates = useDates();
  const statuses = useOrderStatusLabels();
  const types = useOrderTypeLabels();

  return [
    column<PosSoldLine>('name', t('number', 'Number'), FIELD_ICONS.number, 140, (line) => (
      <NameCell onOpen={() => open({ contentType: POS_ORDER_TYPE, contentId: line.orderId })}>
        {line.number}
      </NameCell>
    )),
    column<PosSoldLine>('product', t('product', 'Product'), FIELD_ICONS.product, 200, (line) => (
      <TextCell>{line.name}</TextCell>
    )),
    column<PosSoldLine>('quantity', t('quantity', 'Quantity'), FIELD_ICONS.number, 90, (line) => (
      <TextCell align="end">{format.number(line.quantity)}</TextCell>
    )),
    column<PosSoldLine>(
      'unitPrice',
      t('unit-price', 'Unit price'),
      FIELD_ICONS.amount,
      120,
      (line) => <Money line={line} amount={line.unitPrice} />,
    ),
    column<PosSoldLine>('discount', t('discount', 'Discount'), FIELD_ICONS.percent, 110, (line) => (
      <Money line={line} amount={line.discount} />
    )),
    column<PosSoldLine>('amount', t('amount', 'Amount'), FIELD_ICONS.amount, 130, (line) => (
      <Money line={line} amount={line.amount} />
    )),
    column<PosSoldLine>('taken', t('taken', 'Taken'), FIELD_ICONS.date, 170, (line) => (
      <TextCell>{dates.dateTime(line.orderedAt)}</TextCell>
    )),
    column<PosSoldLine>('paid', t('paid', 'Paid'), FIELD_ICONS.paid, 170, (line) => (
      <TextCell>{dates.dateTime(line.paidAt)}</TextCell>
    )),
    column<PosSoldLine>('status', t('status', 'Status'), FIELD_ICONS.status, 120, (line) => (
      <span className="flex h-8 items-center px-2">
        <Badge variant="secondary">{statuses[line.status]}</Badge>
      </span>
    )),
    column<PosSoldLine>(
      'type',
      t('order-type', 'Order type'),
      FIELD_ICONS.orderType,
      120,
      (line) => <TextCell>{types[line.type]}</TextCell>,
    ),
    column<PosSoldLine>('cashier', t('cashier', 'Cashier'), FIELD_ICONS.cashier, 160, (line) => (
      <Cashier userId={line.userId} />
    )),
    column<PosSoldLine>('buyer', t('buyer', 'Buyer'), FIELD_ICONS.customer, 160, (line) => (
      <span className="flex h-8 min-w-0 items-center px-2">
        <BuyerName order={line} />
      </span>
    )),
  ];
};

/** `/sales/pos/:posId/lines`: every product line of the filtered orders, newest order first. */
export const SoldLinesPage = () => {
  const { t } = useTranslation('sales');
  const { posId, filters, filtered } = useReportInput();

  const query = useInfiniteQuery(
    orpc.posOrders.lines.infiniteOptions({
      input: (offset: number) => ({ ...filters, posId, limit: PAGE, offset }),
      initialPageParam: 0,
      getNextPageParam: nextOffset,
    }),
  );

  const { rows, totalCount } = rowsOf(query.data);

  return (
    <ReportPage page={t('sold-lines', 'Sold lines')} list="sales-pos-lines" totalCount={totalCount}>
      <CursorTable
        tableId="sales_pos_lines"
        columns={useColumns()}
        rows={rows}
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        fetchNextPage={() => void query.fetchNextPage()}
        filtered={filtered}
        empty={
          <EmptyState
            icon={<IconListDetails />}
            title={t('no-lines', 'No lines yet')}
            description={t('no-lines-hint', 'Each product sold on an order shows here as a line.')}
          />
        }
      />
    </ReportPage>
  );
};
