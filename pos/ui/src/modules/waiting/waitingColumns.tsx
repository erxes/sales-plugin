import {
  IconArmchair,
  IconCircleCheck,
  IconCircleDot,
  IconClock,
  IconHash,
  IconTag,
} from '@tabler/icons-react';
import { RecordTableInlineCell, type RecordTableColumnDef } from 'erxes-ui';
import type { OrderRow } from '@/lib/types';
import { shortNumber } from '@/lib/utils';
import { StatusBadge, TypeBadge } from '@/modules/history/OrderBadges';
import { SlotCell } from '@/modules/progress/progressColumns';
import { TimerBadge } from '@/modules/progress/TimerBadge';
import { column, TextCell } from '@/modules/records/PagedTable';

const numberColumn = column<OrderRow>('number', 'Дугаар', IconHash, 110, (order) => (
  <TextCell>
    <span className="font-medium tabular-nums">{shortNumber(order.number)}</span>
  </TextCell>
));

const typeColumn = column<OrderRow>('type', 'Төрөл', IconTag, 120, (order) => (
  <RecordTableInlineCell>
    <TypeBadge type={order.type} />
  </RecordTableInlineCell>
));

const slotColumn = column<OrderRow>('slot', 'Ширээ', IconArmchair, 110, (order) => (
  <SlotCell code={order.slotCode} />
));

export const preparingColumns: RecordTableColumnDef<OrderRow>[] = [
  numberColumn,
  typeColumn,
  slotColumn,
  column('status', 'Төлөв', IconCircleDot, 150, (order) => (
    <RecordTableInlineCell>
      <StatusBadge status={order.status} />
    </RecordTableInlineCell>
  )),
  column('time', 'Хугацаа', IconClock, 120, (order) => (
    <RecordTableInlineCell>
      <TimerBadge date={order.dueAt ?? order.createdAt} isDueDate={Boolean(order.dueAt)} />
    </RecordTableInlineCell>
  )),
];

export const readyColumns: RecordTableColumnDef<OrderRow>[] = [
  numberColumn,
  typeColumn,
  slotColumn,
  column('readyAt', 'Бэлэн болоод', IconCircleCheck, 150, (order) => (
    <RecordTableInlineCell>
      <TimerBadge date={order.updatedAt} isDueDate={false} />
    </RecordTableInlineCell>
  )),
];
