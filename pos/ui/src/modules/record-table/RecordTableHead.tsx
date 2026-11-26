import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useRecordTable } from './recordTableContext';
import { TableHead } from './Table';
import type { HeadView } from './tableView';

/** The line on the side of `head` where the dragged column would land. */
const OverLine = ({ columnId }: { columnId: string }) => {
  const { columnOrder, draggingColumnId, overColumnId } = useRecordTable();

  if (overColumnId !== columnId || !draggingColumnId || draggingColumnId === columnId) return null;

  const onRight = columnOrder.indexOf(draggingColumnId) < columnOrder.indexOf(columnId);

  return (
    <div
      className={cn(
        'pointer-events-none absolute top-0 h-screen w-0.5 bg-primary/40',
        onRight ? 'right-0' : 'left-0',
      )}
    />
  );
};

const SizeHandle = ({ head }: { head: HeadView }) => (
  <span
    aria-hidden="true"
    draggable={false}
    className={cn(
      'absolute bottom-0 right-0 z-10 h-full w-4 cursor-col-resize touch-none select-none after:absolute after:inset-y-2 after:right-0 after:w-px hover:after:bg-border',
      head.resizing && 'after:inset-y-1 after:w-0.5 hover:after:bg-primary',
    )}
    onMouseDown={head.onResize}
    onTouchStart={head.onResize}
    onDoubleClick={head.onResetSize}
  />
);

/** A column's header cell: drag it to move the column, drag its edge to resize it. */
export const RecordTableHead = ({
  head,
  children,
  className,
}: {
  head: HeadView;
  children: ReactNode;
  className?: string;
}) => {
  const { draggingColumnId, setDraggingColumnId, setOverColumnId, moveColumn } = useRecordTable();
  const canDrag = !head.structural && !head.pinned;
  const isDragging = draggingColumnId === head.id;

  const endDrag = () => {
    setDraggingColumnId(null);
    setOverColumnId(null);
  };

  return (
    <TableHead
      className={cn(
        'sticky top-0 z-2 whitespace-nowrap text-xs transition-transform duration-200 [&_svg]:flex-none',
        (isDragging || head.pinned) && 'z-3',
        className,
      )}
      style={{ width: head.width, left: head.left }}
      onDragOver={(event) => {
        if (!draggingColumnId || !canDrag) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOverColumnId(head.id);
      }}
      onDrop={(event) => {
        event.preventDefault();

        if (draggingColumnId && canDrag) moveColumn(draggingColumnId, head.id);

        endDrag();
      }}
    >
      {children}
      {!head.structural && (
        <>
          <span
            aria-hidden="true"
            draggable={canDrag}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', head.id);
              setDraggingColumnId(head.id);
            }}
            onDragEnd={endDrag}
            className={cn(
              'absolute left-0 top-0 h-full w-full',
              canDrag && 'cursor-grab active:cursor-grabbing',
            )}
          />
          {isDragging && (
            <div className="pointer-events-none absolute left-0 top-0 h-screen w-full bg-muted opacity-50" />
          )}
          <SizeHandle head={head} />
          <OverLine columnId={head.id} />
        </>
      )}
    </TableHead>
  );
};
