import { useInfiniteQuery } from '@tanstack/react-query';
import { Skeleton, Table } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '../../components/States.tsx';
import { useMoney, useDates } from '../../lib/format.ts';
import type { Receipt } from '../../lib/types.ts';
import { noCursor, useLoadMore } from '../../lib/useLoadMore.ts';
import { orpc } from '../../orpc.ts';
import { MNT, useEbarimtLabels } from '../labels.ts';
import { StatusBadge } from '../StatusBadge.tsx';
import type { ReceiptFilterState } from './useReceiptFilters.ts';

const PAGE = 50;

const Row = ({ receipt, onOpen }: { receipt: Receipt; onOpen: (id: string) => void }) => {
  const money = useMoney();
  const dates = useDates();
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();
  const sign = receipt.kind === 'return' ? -1 : 1;

  return (
    <Table.Row className="cursor-pointer" onClick={() => onOpen(receipt.id)}>
      <Table.Cell>
        <button type="button" className="text-left font-medium" onClick={() => onOpen(receipt.id)}>
          {receipt.billId ?? receipt.number ?? t('no-bill-id', 'No bill id')}
        </button>
      </Table.Cell>
      <Table.Cell>{dates.dateTime(receipt.createdAt)}</Table.Cell>
      <Table.Cell>
        {receipt.kind === 'return'
          ? t('return', 'Return')
          : labels.contentType[receipt.contentType]}
      </Table.Cell>
      <Table.Cell>{receipt.customerName ?? receipt.customerTin ?? ''}</Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{money(sign * receipt.totalAmount, MNT)}</span>
      </Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{money(sign * receipt.totalVat, MNT)}</span>
      </Table.Cell>
      <Table.Cell>
        <StatusBadge receipt={receipt} />
      </Table.Cell>
    </Table.Row>
  );
};

/** Receipts matching the filters, newest first, loading more on scroll. */
export const ReceiptsTable = ({
  filters,
  onOpen,
}: {
  filters: ReceiptFilterState['filters'];
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');

  const query = useInfiniteQuery(
    orpc.ebarimt.receipts.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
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
            <Table.Head>{t('bill-id', 'Bill id')}</Table.Head>
            <Table.Head>{t('date', 'Date')}</Table.Head>
            <Table.Head>{t('source', 'Source')}</Table.Head>
            <Table.Head>{t('buyer', 'Buyer')}</Table.Head>
            <Table.Head className="text-right">{t('amount', 'Amount')}</Table.Head>
            <Table.Head className="text-right">{t('vat', 'VAT')}</Table.Head>
            <Table.Head>{t('status', 'Status')}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {query.data?.pages
            .flatMap((page) => page.items)
            .map((receipt) => (
              <Row key={receipt.id} receipt={receipt} onOpen={onOpen} />
            ))}
        </Table.Body>
      </Table>
      {(query.isPending || query.isFetchingNextPage) && <Skeleton className="mt-2 h-8" />}
      {query.data?.pages[0]?.items.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {t('no-receipts', 'No receipts')}
        </p>
      )}
      <div ref={sentinel} className="h-px" />
    </div>
  );
};
