import { GripVerticalIcon, PinIcon, PinOffIcon, SettingsIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useRecordTable } from './recordTableContext';
import type { ColumnView } from './tableView';

type Drag = {
  draggingId: string | null;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDrop: (id: string) => void;
};

const ColumnItem = ({
  column,
  isLastVisible,
  drag,
}: {
  column: ColumnView;
  isLastVisible: boolean;
  drag: Drag;
}) => {
  const pinLabel = column.pinned ? 'Тогтоосныг болиулах' : 'Зүүн талд тогтоох';
  const checkboxId = `col-visibility-${column.id}`;

  return (
    <div
      draggable={!column.pinned}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', column.id);
        drag.onDragStart(column.id);
      }}
      onDragEnd={drag.onDragEnd}
      onDragOver={(event) => {
        if (drag.draggingId && !column.pinned) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();

        if (!column.pinned) drag.onDrop(column.id);
      }}
      className={cn(
        'flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-muted/50',
        drag.draggingId === column.id && 'bg-muted opacity-50',
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          'flex flex-none items-center text-muted-foreground',
          column.pinned ? 'cursor-default opacity-30' : 'cursor-grab',
        )}
      >
        <GripVerticalIcon className="size-3.5" />
      </div>
      <Checkbox
        id={checkboxId}
        checked={column.visible}
        disabled={isLastVisible}
        title={isLastVisible ? 'Дор хаяж нэг багана харагдах ёстой' : undefined}
        onCheckedChange={(checked) => column.setVisible(checked === true)}
        className="size-4 rounded-sm border [&_svg]:size-3"
      />
      <Label
        htmlFor={checkboxId}
        className="w-full cursor-pointer select-none truncate text-[13px] font-normal"
      >
        {column.label}
      </Label>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        title={pinLabel}
        aria-label={pinLabel}
        className="size-5 flex-none text-muted-foreground hover:text-foreground"
        onClick={(event) => {
          event.preventDefault();
          column.togglePin();
        }}
      >
        {column.pinned ? <PinOffIcon className="size-3.5" /> : <PinIcon className="size-3.5" />}
      </Button>
    </div>
  );
};

/** The column menu: show, hide, pin and reorder the columns. */
export const RecordTableColumnSelector = () => {
  const { columns, columnSelectorOpen, setColumnSelectorOpen, moveColumn } = useRecordTable();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const visible = columns.filter((column) => column.visible);

  if (!columns.length) return null;

  const drag: Drag = {
    draggingId,
    onDragStart: setDraggingId,
    onDragEnd: () => setDraggingId(null),
    onDrop: (overId) => {
      if (draggingId) moveColumn(draggingId, overId);

      setDraggingId(null);
    },
  };

  return (
    <DropdownMenu open={columnSelectorOpen} onOpenChange={setColumnSelectorOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          aria-label="Баганын тохиргоо"
          className="h-full w-full rounded-none px-0"
        >
          <SettingsIcon className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-(--radix-dropdown-menu-content-available-height) w-72 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain p-1"
      >
        {columns.map((column) => (
          <ColumnItem
            key={column.id}
            column={column}
            drag={drag}
            isLastVisible={visible.length === 1 && visible[0]?.id === column.id}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
