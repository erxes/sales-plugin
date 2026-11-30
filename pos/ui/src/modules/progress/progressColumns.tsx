import {
  IconAlarm,
  IconArmchair,
  IconCalendarPlus,
  IconCircleDot,
  IconClock,
  IconHash,
  IconNote,
  IconPackage,
  IconTag,
} from '@tabler/icons-react';
import { Badge, RecordTableInlineCell, type RecordTableColumnDef } from 'erxes-ui';
import type { Order } from '@/lib/types';
import { StatusBadge, TypeBadge } from '@/modules/history/OrderBadges';
import {
  column,
  moreColumn,
  NameCell,
  RelativeDateCell,
  TextCell,
} from '@/modules/records/PagedTable';
import { KitchenItemAction } from './KitchenItemAction';
import { linesToMake, noteOf, useSlotName } from './kitchenOrder';
import { ReadyButton } from './ReadyButton';
import { TimerBadge } from './TimerBadge';
import { useKitchenPanel } from './useKitchenPanel';

const NumberCell = ({ order }: { order: Order }) => {
  const [, setOrderId] = useKitchenPanel();

  return <NameCell onOpen={() => void setOrderId(order.id)}>{order.number}</NameCell>;
};

const StatusCell = ({ order }: { order: Order }) => (
  <RecordTableInlineCell>
    <StatusBadge status={order.status} />
    {order.isPre && (
      <Badge variant="warning">
        <IconAlarm aria-hidden />
        Урьдчилсан
      </Badge>
    )}
  </RecordTableInlineCell>
);

export const SlotCell = ({ code }: { code: string | null }) => (
  <TextCell>{useSlotName(code)}</TextCell>
);

const readyColumn: RecordTableColumnDef<Order> = {
  id: 'ready',
  size: 96,
  enableHiding: false,
  enableResizing: false,
  header: () => null,
  cell: ({ row }) => (
    <RecordTableInlineCell>
      <ReadyButton id={row.original.id} />
    </RecordTableInlineCell>
  ),
};

export const progressColumns: RecordTableColumnDef<Order>[] = [
  moreColumn((order) => <KitchenItemAction order={order} />),
  column('number', 'Дугаар', IconHash, 160, (order) => <NumberCell order={order} />),
  column('status', 'Төлөв', IconCircleDot, 230, (order) => <StatusCell order={order} />),
  column('type', 'Төрөл', IconTag, 120, (order) => (
    <RecordTableInlineCell>
      <TypeBadge type={order.type} />
    </RecordTableInlineCell>
  )),
  column('slot', 'Ширээ', IconArmchair, 110, (order) => <SlotCell code={order.slotCode} />),
  column('timer', 'Хугацаа', IconClock, 130, (order) => (
    <RecordTableInlineCell>
      <TimerBadge date={order.dueAt ?? order.updatedAt} isDueDate={Boolean(order.dueAt)} />
    </RecordTableInlineCell>
  )),
  column('items', 'Бараа', IconPackage, 90, (order) => (
    <TextCell>{linesToMake(order).length}</TextCell>
  )),
  column('note', 'Тайлбар', IconNote, 260, (order) => <TextCell muted>{noteOf(order)}</TextCell>),
  column('createdAt', 'Үүсгэсэн', IconCalendarPlus, 150, (order) => (
    <RelativeDateCell value={order.createdAt} />
  )),
  readyColumn,
];
