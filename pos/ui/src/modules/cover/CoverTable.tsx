import type { ColumnDef } from '@tanstack/react-table';
import {
  CalendarClockIcon,
  CalendarPlusIcon,
  CalendarRangeIcon,
  CircleDotIcon,
  CloudIcon,
  TimerResetIcon,
  UserIcon,
  UserPenIcon,
} from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import type { Cover } from '@/lib/types';
import { RelativeDateDisplay } from '@/modules/display/RelativeDateDisplay';
import { RecordTable } from '@/modules/record-table/RecordTable';
import {
  RecordTableInlineAnchor,
  RecordTableInlineCell,
} from '@/modules/record-table/RecordTableInline';
import { CoverItemAction } from './CoverItemAction';
import { CoverStatusBadge, CoverSyncState } from './CoverStatus';

const DateCell = ({ value }: { value: Date | null }) => (
  <RecordTableInlineCell className="text-xs font-medium text-muted-foreground">
    <RelativeDateDisplay value={value}>
      <RelativeDateDisplay.Value value={value} />
    </RelativeDateDisplay>
  </RecordTableInlineCell>
);

/** A cashier by their email, behind its first letter. */
const UserCell = ({ userId }: { userId: string | null }) => {
  const { config } = useConfig();
  const email = config.users.find((user) => user.id === userId)?.email;

  if (!email) return <RecordTableInlineCell />;

  return (
    <RecordTableInlineCell>
      <span
        aria-hidden="true"
        className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-muted text-[11px] uppercase text-muted-foreground"
      >
        {email.charAt(0)}
      </span>
      <span className="truncate">{email}</span>
    </RecordTableInlineCell>
  );
};

const columnsOf = (
  onOpen: (id: string) => void,
  onPrint: (id: string) => void,
): ColumnDef<Cover>[] => [
  {
    id: 'more',
    size: 33,
    enableHiding: false,
    enableResizing: false,
    header: () => null,
    cell: ({ row }) => <CoverItemAction cover={row.original} onOpen={onOpen} onPrint={onPrint} />,
  },
  {
    id: 'period',
    size: 280,
    header: () => <RecordTable.InlineHead icon={CalendarRangeIcon} label="Хугацаа" />,
    cell: ({ row: { original } }) => (
      <RecordTableInlineCell>
        <RecordTableInlineAnchor className="tabular-nums" onClick={() => onOpen(original.id)}>
          {formatDate(original.beginAt)}
          <span className="px-1.5 text-muted-foreground">→</span>
          {formatDate(original.endAt)}
        </RecordTableInlineAnchor>
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'status',
    size: 190,
    header: () => <RecordTable.InlineHead icon={CircleDotIcon} label="Төлөв" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        <CoverStatusBadge status={row.original.status} />
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'sync',
    size: 170,
    header: () => <RecordTable.InlineHead icon={CloudIcon} label="erxes" />,
    cell: ({ row }) => (
      <RecordTableInlineCell className="text-xs font-medium">
        <CoverSyncState cover={row.original} />
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'createdUser',
    size: 230,
    header: () => <RecordTable.InlineHead icon={UserIcon} label="Үүсгэсэн" />,
    cell: ({ row }) => <UserCell userId={row.original.userId} />,
  },
  {
    id: 'createdAt',
    size: 160,
    header: () => <RecordTable.InlineHead icon={CalendarPlusIcon} label="Үүсгэсэн огноо" />,
    cell: ({ row }) => <DateCell value={row.original.createdAt} />,
  },
  {
    id: 'updatedBy',
    size: 230,
    header: () => <RecordTable.InlineHead icon={UserPenIcon} label="Өөрчилсөн" />,
    cell: ({ row }) => <UserCell userId={row.original.updatedBy} />,
  },
  {
    id: 'updatedAt',
    size: 160,
    header: () => <RecordTable.InlineHead icon={CalendarClockIcon} label="Өөрчилсөн огноо" />,
    cell: ({ row }) => <DateCell value={row.original.updatedAt} />,
  },
];

const EmptyCovers = () => (
  <div className="absolute inset-0 top-9 flex items-center justify-center">
    <div className="flex flex-col items-center text-center">
      <TimerResetIcon className="mb-6 size-12 text-zinc-400" strokeWidth={1.5} />
      <h3 className="text-base font-semibold text-foreground">Хаалт олдсонгүй</h3>
      <p className="mt-1 text-[13px] text-muted-foreground">
        Шүүлтүүрээ өөрчлөх эсвэл шинэ хаалт нэмнэ үү
      </p>
    </div>
  </div>
);

/**
 * The cash-ups in a record table: the period opens one in the side panel, the row's menu acts on
 * it. More rows load as the last ones scroll into view.
 */
export const CoverTable = ({
  covers,
  loading,
  hasMore,
  onLoadMore,
  onOpen,
  onPrint,
}: {
  covers: Cover[];
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onOpen: (id: string) => void;
  onPrint: (id: string) => void;
}) => (
  <RecordTable.Provider
    columns={columnsOf(onOpen, onPrint)}
    data={covers}
    stickyColumns={['more', 'period']}
    tableId="pos_covers"
    className="h-full"
  >
    <RecordTable.Scroll>
      <RecordTable>
        <RecordTable.Header showColumnSelector />
        <RecordTable.Body>
          {loading ? <RecordTable.RowSkeleton rows={12} /> : <RecordTable.RowList />}
          {!loading && hasMore && <RecordTable.RowSkeleton handleInView={onLoadMore} />}
        </RecordTable.Body>
      </RecordTable>
    </RecordTable.Scroll>
    {!loading && !hasMore && !covers.length && <EmptyCovers />}
  </RecordTable.Provider>
);
