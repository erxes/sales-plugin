import {
  IconCoins,
  IconFileText,
  IconLayoutKanban,
  IconUserCircle,
  IconWallet,
} from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type RecordTableColumnDef, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  column,
  CursorTable,
  leadingColumns,
  NameCell,
  TextCell,
} from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { ListParams } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { usePoints } from '@/loyalty/labels.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import { useWallets } from '@/loyalty/record/accountRecord.ts';
import type { PointRow, PointSource } from '@/loyalty/scores/labels.ts';
import { type Kind, useDrill } from './pointsQuery.ts';

const PAGE = 50;

type Row = PointRow & { id: string };

/** The source's entries matching the filters and the opened sum, newest first. */
export const usePointEntries = (source: PointSource, filters: ListParams) => {
  const { kind, period } = useDrill();

  return useInfiniteQuery(
    orpc.loyaltyPoints.list.infiniteOptions({
      input: (cursor) => ({ source, filter: filters.filter, kind, period, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );
};

/** The words for an entry's kind. */
export const useKindLabels = (): Record<Kind, string> => {
  const { t } = useTranslation('sales');

  return {
    earned: t('earned', 'Earned'),
    spent: t('spent', 'Spent'),
    refunded: t('refunded', 'Refunded'),
    recalculated: t('recalculated', 'Recalculated'),
    other: t('expired-or-reset', 'Expired or reset'),
  };
};

const kindOf = (kind: string): Kind =>
  kind.startsWith('recalculated')
    ? 'recalculated'
    : kind === 'earned' || kind === 'spent' || kind === 'refunded'
      ? kind
      : 'other';

const When = ({ row }: { row: Row }) => <TextCell>{useDates().dateTime(row.createdAt)}</TextCell>;

const useColumns = (
  source: PointSource,
  onOpen: (id: string) => void,
): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('sales');
  const kinds = useKindLabels();
  const points = usePoints();
  const { number } = useFormat();
  const wallets = new Map((useWallets().data ?? []).map((wallet) => [wallet.id, wallet.name]));

  return [
    ...leadingColumns<Row>(onOpen),
    column<Row>(
      'name',
      source === 'deal' ? t('deal', 'Deal') : t('pos-order', 'POS order'),
      IconFileText,
      220,
      (row) => <NameCell onOpen={() => onOpen(row.id)}>{row.targetName}</NameCell>,
    ),
    column<Row>('owner', t('owner', 'Owner'), IconUserCircle, 200, (row) => (
      <span className="flex h-8 min-w-0 items-center px-1">
        <Owner type={row.ownerType} id={row.ownerId} />
      </span>
    )),
    column<Row>('kind', t('kind', 'Kind'), FIELD_ICONS.status, 130, (row) => (
      <TextCell>{kinds[kindOf(row.kind)]}</TextCell>
    )),
    column<Row>('points', t('points', 'Points'), IconCoins, 100, (row) => (
      <TextCell align="end">
        {row.points > 0 ? `+${points(row.points)}` : number(row.points)}
      </TextCell>
    )),
    column<Row>('wallet', t('wallet', 'Wallet'), IconWallet, 150, (row) => (
      <TextCell>{wallets.get(row.walletId) ?? ''}</TextCell>
    )),
    column<Row>(
      'group',
      source === 'deal' ? t('pipeline', 'Pipeline') : t('pos', 'POS'),
      IconLayoutKanban,
      180,
      (row) => (
        <TextCell>
          {[row.parentName, row.groupName, row.stageName].filter(Boolean).join(' / ')}
        </TextCell>
      ),
    ),
    column<Row>('when', t('when', 'When'), FIELD_ICONS.date, 150, (row) => <When row={row} />),
  ];
};

/** The entries: the record each was for, its owner, kind, points, wallet and place. */
export const PointsTable = ({
  source,
  query,
  filtered,
  empty,
  onOpen,
}: {
  source: PointSource;
  query: ReturnType<typeof usePointEntries>;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (targetId: string) => void;
}) => {
  const rows = (query.data?.pages.flatMap((page) => page.items) ?? []).map((row) => ({
    ...row,
    id: row.entryId,
  }));

  const targetOf = new Map(rows.map((row) => [row.id, row.targetId]));

  return (
    <CursorTable
      tableId={`sales_loyalty_points_${source}`}
      columns={useColumns(source, (id) => onOpen(targetOf.get(id) ?? id))}
      rows={rows}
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
