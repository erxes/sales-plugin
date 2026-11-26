import type { ColumnDef } from '@tanstack/react-table';
import {
  CalendarClockIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CircleDotIcon,
  CoinsIcon,
  HashIcon,
  TagIcon,
  UserIcon,
} from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { formatNum, toMajor } from '@/lib/money';
import type { OrderRow } from '@/lib/types';
import { RelativeDateDisplay } from '@/modules/display/RelativeDateDisplay';
import { RecordTable } from '@/modules/record-table/RecordTable';
import {
  RecordTableInlineAnchor,
  RecordTableInlineCell,
} from '@/modules/record-table/RecordTableInline';
import { HistoryItemAction } from './HistoryItemAction';
import { useHistoryPanel } from './useHistoryPanel';
import { StatusBadge, TypeBadge } from './OrderBadges';

/** The order's number, which opens its detail. */
const NumberCell = ({ order }: { order: OrderRow }) => {
  const [, setPanel] = useHistoryPanel();

  return (
    <RecordTableInlineCell>
      <RecordTableInlineAnchor
        className="tabular-nums"
        onClick={() => setPanel({ view: 'detail', id: order.id })}
      >
        {order.number}
      </RecordTableInlineAnchor>
    </RecordTableInlineCell>
  );
};

const AmountCell = ({ amount }: { amount: number }) => {
  const { currency } = useConfig();

  return (
    <RecordTableInlineCell className="tabular-nums">
      <span className="truncate">{formatNum(toMajor(amount, currency))}</span>
    </RecordTableInlineCell>
  );
};

/** How long ago, with the exact time on hover. */
const RelativeDateCell = ({ value }: { value: Date | null }) => {
  if (!value) return <RecordTableInlineCell />;

  return (
    <RelativeDateDisplay value={value} asChild>
      <RecordTableInlineCell className="text-xs font-medium text-muted-foreground">
        <RelativeDateDisplay.Value value={value} />
      </RecordTableInlineCell>
    </RelativeDateDisplay>
  );
};

const DateCell = ({ value }: { value: Date | null }) => (
  <RecordTableInlineCell className="text-xs tabular-nums text-muted-foreground">
    <span className="truncate">{value ? formatDate(value) : ''}</span>
  </RecordTableInlineCell>
);

/** The cashier who made the order: an initial, then their email. */
const UserCell = ({ userId }: { userId: string | null }) => {
  const { config } = useConfig();
  const user = config.users.find((one) => one.id === userId);
  const name = user?.email || user?.fullName;

  if (!name) return <RecordTableInlineCell />;

  return (
    <RecordTableInlineCell>
      <span
        aria-hidden="true"
        className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-muted text-[11px] uppercase text-muted-foreground"
      >
        {name.charAt(0)}
      </span>
      <span className="truncate">{name}</span>
    </RecordTableInlineCell>
  );
};

/** The history's columns, as erxes 3.0 lists orders; `more` holds each row's actions. */
export const historyColumns: ColumnDef<OrderRow>[] = [
  {
    id: 'more',
    size: 33,
    enableHiding: false,
    enableResizing: false,
    header: () => null,
    cell: ({ row }) => <HistoryItemAction order={row.original} />,
  },
  {
    id: 'number',
    size: 160,
    header: () => <RecordTable.InlineHead icon={HashIcon} label="Дугаар" />,
    cell: ({ row }) => <NumberCell order={row.original} />,
  },
  {
    id: 'status',
    size: 120,
    header: () => <RecordTable.InlineHead icon={CircleDotIcon} label="Төлөв" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        <StatusBadge status={row.original.status} />
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'totalAmount',
    size: 140,
    header: () => <RecordTable.InlineHead icon={CoinsIcon} label="Дүн" />,
    cell: ({ row }) => <AmountCell amount={row.original.totalAmount} />,
  },
  {
    id: 'type',
    size: 120,
    header: () => <RecordTable.InlineHead icon={TagIcon} label="Төрөл" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        <TypeBadge type={row.original.type} />
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'createdAt',
    size: 170,
    header: () => <RecordTable.InlineHead icon={CalendarPlusIcon} label="Үүсгэсэн огноо" />,
    cell: ({ row }) => <RelativeDateCell value={row.original.createdAt} />,
  },
  {
    id: 'updatedAt',
    size: 170,
    header: () => <RecordTable.InlineHead icon={CalendarClockIcon} label="Өөрчилсөн огноо" />,
    cell: ({ row }) => <RelativeDateCell value={row.original.updatedAt} />,
  },
  {
    id: 'paidAt',
    size: 190,
    header: () => <RecordTable.InlineHead icon={CalendarIcon} label="Төлбөр төлсөн огноо" />,
    cell: ({ row }) => <DateCell value={row.original.paidAt} />,
  },
  {
    id: 'user',
    size: 240,
    header: () => <RecordTable.InlineHead icon={UserIcon} label="Хэрэглэгч" />,
    cell: ({ row }) => <UserCell userId={row.original.userId} />,
  },
];
