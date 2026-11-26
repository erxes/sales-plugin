import type { ColumnDef } from '@tanstack/react-table';
import {
  CircleDotIcon,
  ClockIcon,
  FileDiffIcon,
  HashIcon,
  HistoryIcon,
  LayersIcon,
  UserIcon,
} from 'lucide-react';
import { useRef } from 'react';
import { useConfig } from '@/hooks/useConfig';
import { RelativeDateDisplay } from '@/modules/display/RelativeDateDisplay';
import { RecordTable } from '@/modules/record-table/RecordTable';
import {
  RecordTableInlineAnchor,
  RecordTableInlineCell,
} from '@/modules/record-table/RecordTableInline';
import { ActionBadge, SourceBadge } from './LogBadge';
import { OrderLogItemAction } from './OrderLogItemAction';
import { changeSummary, logTarget, type OrderLog } from './orderLogUtils';

type RowHandlers = {
  onOpen: (id: string) => void;
  onOpenOrder: (orderId: string) => void;
  userLabel: (userId: string) => string;
};

const UserCell = ({ label }: { label: string }) => (
  <RecordTableInlineCell>
    <span
      aria-hidden="true"
      className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-muted text-[11px] uppercase text-muted-foreground"
    >
      {label.charAt(0)}
    </span>
    <span className="truncate">{label}</span>
  </RecordTableInlineCell>
);

const ChangesCell = ({ log }: { log: OrderLog }) => {
  const { currency } = useConfig();

  return (
    <RecordTableInlineCell className="text-xs tabular-nums text-muted-foreground">
      <span className="truncate">{changeSummary(log, currency)}</span>
    </RecordTableInlineCell>
  );
};

const columnsOf = ({ onOpen, onOpenOrder, userLabel }: RowHandlers): ColumnDef<OrderLog>[] => [
  {
    id: 'more',
    size: 33,
    enableHiding: false,
    enableResizing: false,
    header: () => null,
    cell: ({ row }) => (
      <OrderLogItemAction log={row.original} onOpen={onOpen} onOpenOrder={onOpenOrder} />
    ),
  },
  {
    id: 'target',
    size: 190,
    header: () => <RecordTable.InlineHead icon={HashIcon} label="Объект" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        <RecordTableInlineAnchor className="tabular-nums" onClick={() => onOpen(row.original.id)}>
          {logTarget(row.original)}
        </RecordTableInlineAnchor>
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'occurredAt',
    size: 170,
    header: () => <RecordTable.InlineHead icon={ClockIcon} label="Хэзээ" />,
    cell: ({ row }) => (
      <RelativeDateDisplay value={row.original.occurredAt} asChild>
        <RecordTableInlineCell className="text-xs font-medium text-muted-foreground">
          <RelativeDateDisplay.Value value={row.original.occurredAt} />
        </RecordTableInlineCell>
      </RelativeDateDisplay>
    ),
  },
  {
    id: 'source',
    size: 130,
    header: () => <RecordTable.InlineHead icon={LayersIcon} label="Эх үүсвэр" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        <SourceBadge log={row.original} />
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'action',
    size: 130,
    header: () => <RecordTable.InlineHead icon={CircleDotIcon} label="Үйлдэл" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        <ActionBadge log={row.original} />
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'user',
    size: 230,
    header: () => <RecordTable.InlineHead icon={UserIcon} label="Хэрэглэгч" />,
    cell: ({ row }) => <UserCell label={userLabel(row.original.userId)} />,
  },
  {
    id: 'changes',
    size: 300,
    header: () => <RecordTable.InlineHead icon={FileDiffIcon} label="Өөрчлөлт" />,
    cell: ({ row }) => <ChangesCell log={row.original} />,
  },
];

const EmptyState = ({ error }: { error: string | undefined }) => (
  <div className="absolute inset-0 top-9 flex items-center justify-center">
    <div className="flex flex-col items-center px-4 text-center">
      <HistoryIcon className="mb-6 size-12 text-zinc-400" strokeWidth={1.5} />
      <h3 className="text-base font-semibold text-foreground">Өөрчлөлтийн лог олдсонгүй</h3>
      <p role={error ? 'alert' : undefined} className="mt-1 text-[13px] text-muted-foreground">
        {error ?? 'Шүүлтүүр эсвэл огноогоо өөрчлөөд дахин харна уу'}
      </p>
    </div>
  </div>
);

/** The logs as erxes 3.0's record table; the next page loads as its last rows scroll in. */
export const OrderLogsTable = ({
  logs,
  loading,
  error,
  hasNextPage,
  onLoadMore,
  ...handlers
}: RowHandlers & {
  logs: OrderLog[];
  loading: boolean;
  error: string | undefined;
  hasNextPage: boolean;
  onLoadMore: () => void;
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  return (
    <RecordTable.Provider
      columns={columnsOf(handlers)}
      data={logs}
      stickyColumns={['more', 'target']}
      tableId="pos_order_logs"
      className="h-full"
    >
      <RecordTable.Scroll ref={scrollRef}>
        <RecordTable>
          <RecordTable.Header showColumnSelector />
          <RecordTable.Body>
            {loading ? <RecordTable.RowSkeleton rows={12} /> : <RecordTable.RowList />}
            {!loading && hasNextPage && (
              <RecordTable.RowSkeleton rows={3} handleInView={onLoadMore} root={scrollRef} />
            )}
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.Scroll>
      {!loading && !logs.length && <EmptyState error={error} />}
    </RecordTable.Provider>
  );
};
