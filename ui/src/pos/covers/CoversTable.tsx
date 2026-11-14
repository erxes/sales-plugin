import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Skeleton, Table, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '../../components/States.tsx';
import { useDates } from '../../lib/format.ts';
import { nameOf, useMembers } from '../../lib/people.ts';
import type { PosCover } from '../../lib/types.ts';
import { noCursor, useLoadMore } from '../../lib/useLoadMore.ts';
import { orpc } from '../../orpc.ts';
import { useCoverStatusLabels } from '../labels.ts';
import { coverTotal } from './coverTotals.ts';
import type { CoverFilterState } from './useCoverFilters.ts';

const PAGE = 50;

const Row = ({ cover, onOpen }: { cover: PosCover; onOpen: (id: string) => void }) => {
  const dates = useDates();
  const format = useFormat();
  const { t } = useTranslation('sales');
  const statuses = useCoverStatusLabels();
  const cashiers = useMembers([cover.userId]);
  const label = dates.dateTime(cover.endAt) || t('open-shift', 'Open shift');

  return (
    <Table.Row className="cursor-pointer" onClick={() => onOpen(cover.id)}>
      <Table.Cell>
        <button type="button" className="font-medium" onClick={() => onOpen(cover.id)}>
          {label}
        </button>
      </Table.Cell>
      <Table.Cell>{dates.dateTime(cover.beginAt)}</Table.Cell>
      <Table.Cell>{nameOf(cover.userId ? cashiers.get(cover.userId) : undefined)}</Table.Cell>
      <Table.Cell>
        <Badge variant="secondary">{statuses[cover.status]}</Badge>
      </Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{format.number(coverTotal(cover))}</span>
      </Table.Cell>
      <Table.Cell className="max-w-64">
        <span className="block truncate text-muted-foreground">{cover.note}</span>
      </Table.Cell>
    </Table.Row>
  );
};

/** The POS's cash-ups, newest first, a page at a time as the list scrolls. */
export const CoversTable = ({
  posId,
  filters,
  onOpen,
}: {
  posId: string;
  filters: CoverFilterState['filters'];
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');

  const query = useInfiniteQuery(
    orpc.posCovers.list.infiniteOptions({
      input: (cursor) => ({ ...filters, posId, limit: PAGE, cursor }),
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
            <Table.Head>{t('shift-end', 'Shift end')}</Table.Head>
            <Table.Head>{t('shift-start', 'Shift start')}</Table.Head>
            <Table.Head>{t('cashier', 'Cashier')}</Table.Head>
            <Table.Head>{t('status', 'Status')}</Table.Head>
            <Table.Head className="text-right">{t('counted', 'Counted')}</Table.Head>
            <Table.Head>{t('note', 'Note')}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {query.data?.pages
            .flatMap((page) => page.items)
            .map((cover) => (
              <Row key={cover.id} cover={cover} onOpen={onOpen} />
            ))}
        </Table.Body>
      </Table>
      {(query.isPending || query.isFetchingNextPage) && <Skeleton className="mt-2 h-8" />}
      {query.data?.pages[0]?.items.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {t('no-covers', 'No covers')}
        </p>
      )}
      <div ref={sentinel} className="h-px" />
    </div>
  );
};
