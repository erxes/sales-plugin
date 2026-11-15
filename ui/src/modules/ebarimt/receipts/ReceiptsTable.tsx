import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates, useMoney } from '~/lib/format.ts';
import type { Receipt } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { MNT, useEbarimtLabels } from '@/ebarimt/labels.ts';
import { StatusBadge } from '@/ebarimt/StatusBadge.tsx';
import type { ReceiptFilters } from './useReceiptFilters.ts';

const PAGE = 50;

/** A return counts against the totals, so its amounts read negative. */
const Money = ({ receipt, amount }: { receipt: Receipt; amount: number }) => (
  <TextCell align="end">{useMoney()((receipt.kind === 'return' ? -1 : 1) * amount, MNT)}</TextCell>
);

const Created = ({ receipt }: { receipt: Receipt }) => (
  <TextCell>{useDates().dateTime(receipt.createdAt)}</TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Receipt>[] => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();

  return [
    column<Receipt>('name', t('bill-id', 'Bill id'), FIELD_ICONS.number, 240, (receipt) => (
      <NameCell onOpen={() => onOpen(receipt.id)}>
        {receipt.billId ?? receipt.number ?? t('no-bill-id', 'No bill id')}
      </NameCell>
    )),
    column<Receipt>('date', t('date', 'Date'), FIELD_ICONS.date, 170, (receipt) => (
      <Created receipt={receipt} />
    )),
    column<Receipt>('source', t('source', 'Source'), FIELD_ICONS.source, 120, (receipt) => (
      <TextCell>
        {receipt.kind === 'return'
          ? t('return', 'Return')
          : labels.contentType[receipt.contentType]}
      </TextCell>
    )),
    column<Receipt>('buyer', t('buyer', 'Buyer'), FIELD_ICONS.customer, 180, (receipt) => (
      <TextCell>{receipt.customerName ?? receipt.customerTin ?? ''}</TextCell>
    )),
    column<Receipt>('amount', t('amount', 'Amount'), FIELD_ICONS.amount, 140, (receipt) => (
      <Money receipt={receipt} amount={receipt.totalAmount} />
    )),
    column<Receipt>('vat', t('vat', 'VAT'), FIELD_ICONS.tax, 120, (receipt) => (
      <Money receipt={receipt} amount={receipt.totalVat} />
    )),
    column<Receipt>('status', t('status', 'Status'), FIELD_ICONS.status, 120, (receipt) => (
      <span className="flex h-8 items-center px-2">
        <StatusBadge receipt={receipt} />
      </span>
    )),
  ];
};

/** Receipts matching the filters, newest first, loading more on scroll. */
export const ReceiptsTable = ({
  filters,
  filtered,
  empty,
  onOpen,
}: {
  filters: ReceiptFilters;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => {
  const query = useInfiniteQuery(
    orpc.ebarimt.receipts.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <CursorTable
      tableId="sales_ebarimt_receipts"
      columns={useColumns(onOpen)}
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
