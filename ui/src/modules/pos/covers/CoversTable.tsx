import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, type RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { ListParams, PosCover } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { useCoverStatusLabels } from '@/pos/labels.ts';
import { useOrgMoney } from '@/pos/reports/useOrgMoney.ts';
import { coverTotals } from './coverTotals.ts';

const PAGE = 50;

const ShiftEnd = ({ cover, onOpen }: { cover: PosCover; onOpen: (id: string) => void }) => {
  const { t } = useTranslation('sales');

  return (
    <NameCell onOpen={() => onOpen(cover.id)}>
      {useDates().dateTime(cover.endAt) || t('open-shift', 'Open shift')}
    </NameCell>
  );
};

const ShiftStart = ({ cover }: { cover: PosCover }) => (
  <TextCell>{useDates().dateTime(cover.beginAt)}</TextCell>
);

const Cashier = ({ cover }: { cover: PosCover }) => {
  const cashiers = useMembers([cover.userId]);

  return <TextCell>{nameOf(cover.userId ? cashiers.get(cover.userId) : undefined)}</TextCell>;
};

const Counted = ({ cover }: { cover: PosCover }) => (
  <TextCell align="end">{useOrgMoney()(coverTotals(cover).counted)}</TextCell>
);

/** What the orders say less what was counted, as the till shows it; none when they agree. */
const Difference = ({ cover }: { cover: PosCover }) => {
  const money = useOrgMoney();
  const { difference } = coverTotals(cover);

  return <TextCell align="end">{difference === 0 ? '' : money(difference)}</TextCell>;
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<PosCover>[] => {
  const { t } = useTranslation('sales');
  const statuses = useCoverStatusLabels();

  return [
    column<PosCover>('name', t('shift-end', 'Shift end'), FIELD_ICONS.closeDate, 180, (cover) => (
      <ShiftEnd cover={cover} onOpen={onOpen} />
    )),
    column<PosCover>('start', t('shift-start', 'Shift start'), FIELD_ICONS.date, 170, (cover) => (
      <ShiftStart cover={cover} />
    )),
    column<PosCover>('cashier', t('cashier', 'Cashier'), FIELD_ICONS.cashier, 160, (cover) => (
      <Cashier cover={cover} />
    )),
    column<PosCover>('status', t('status', 'Status'), FIELD_ICONS.status, 120, (cover) => (
      <span className="flex h-8 items-center px-2">
        <Badge variant="secondary">{statuses[cover.status]}</Badge>
      </span>
    )),
    column<PosCover>('counted', t('counted', 'Counted'), FIELD_ICONS.amount, 130, (cover) => (
      <Counted cover={cover} />
    )),
    column<PosCover>(
      'difference',
      t('difference', 'Difference'),
      FIELD_ICONS.amount,
      130,
      (cover) => <Difference cover={cover} />,
    ),
    column<PosCover>('note', t('note', 'Note'), FIELD_ICONS.description, 260, (cover) => (
      <TextCell>{cover.note}</TextCell>
    )),
  ];
};

/** The POS's cash-ups, newest first, a page at a time as the list scrolls. */
/** The POS's covers matching the filters, a page at a time; the page and its table share it. */
export const useCovers = (posId: string, filters: ListParams) =>
  useInfiniteQuery(
    orpc.posCovers.list.infiniteOptions({
      input: (cursor) => ({ ...filters, posId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

export const CoversTable = ({
  posId,
  filters,
  filtered,
  empty,
  onOpen,
}: {
  posId: string;
  filters: ListParams;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => {
  const query = useCovers(posId, filters);

  return (
    <CursorTable
      tableId="sales_pos_covers"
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
