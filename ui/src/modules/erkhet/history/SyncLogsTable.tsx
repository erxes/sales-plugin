import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, type RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { ListParams, SyncLog } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { useErkhetLabels } from '@/erkhet/labels.ts';

const PAGE = 50;

const VARIANTS = {
  success: 'success',
  failed: 'destructive',
  pending: 'info',
} as const satisfies Record<SyncLog['status'], string>;

/** Whether Erkhet took it, refused it, or it is on its way. */
export const SyncStatus = ({ log }: { log: Pick<SyncLog, 'status'> }) => (
  <Badge variant={VARIANTS[log.status]}>{useErkhetLabels().status[log.status]}</Badge>
);

const Created = ({ log }: { log: SyncLog }) => (
  <TextCell>{useDates().dateTime(log.createdAt)}</TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<SyncLog>[] => {
  const { t } = useTranslation('sales');
  const labels = useErkhetLabels();

  return [
    column<SyncLog>('name', t('erkhet-action', 'Action'), FIELD_ICONS.name, 260, (log) => (
      <NameCell onOpen={() => onOpen(log.id)}>{log.action}</NameCell>
    )),
    column<SyncLog>('date', t('date', 'Date'), FIELD_ICONS.date, 170, (log) => (
      <Created log={log} />
    )),
    column<SyncLog>('source', t('source', 'Source'), FIELD_ICONS.source, 120, (log) => (
      <TextCell>{labels.contentType[log.contentType]}</TextCell>
    )),
    column<SyncLog>('status', t('status', 'Status'), FIELD_ICONS.status, 110, (log) => (
      <span className="flex h-8 items-center px-2">
        <SyncStatus log={log} />
      </span>
    )),
    column<SyncLog>('error', t('error', 'Error'), FIELD_ICONS.description, 320, (log) => (
      <TextCell>{log.error ?? ''}</TextCell>
    )),
  ];
};

/** What went to Erkhet matching the filters, a page at a time; the page and its table share it. */
export const useSyncLogs = (filters: ListParams) =>
  useInfiniteQuery(
    orpc.erkhet.syncLogs.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

/** What went to Erkhet, matching the filters, newest first. */
export const SyncLogsTable = ({
  filters,
  filtered,
  empty,
  onOpen,
}: {
  filters: ListParams;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => {
  const query = useSyncLogs(filters);

  return (
    <CursorTable
      tableId="sales_erkhet_sync_logs"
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
