import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnOrderState,
  type ColumnPinningState,
  type ColumnSizingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { useEffect, useState, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/utils';
import { arrayMove, isStructuralColumn } from './columnUtils';
import { RecordTableContext } from './recordTableContext';
import { readTablePrefs, writeTablePrefs } from './tablePrefs';
import { buildTableView } from './tableView';

/** Once any column is pinned, the structural ones (row actions) pin first. */
const withStructuralPinned = (pinning: ColumnPinningState, columnIds: string[]) => {
  const left = pinning.left ?? [];
  const structural = columnIds.filter((id) => isStructuralColumn(id) && !left.includes(id));

  if (!left.length || !structural.length) return pinning;

  return { ...pinning, left: [...structural, ...left] };
};

/** The columns' state, starting from what this member left under `tableId`. */
const useColumnState = (tableId: string | undefined, stickyColumns: string[] | undefined) => {
  const [prefs] = useState(() => readTablePrefs(tableId));
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(prefs.columnOrder ?? []);

  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(
    prefs.columnVisibility ?? {},
  );

  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>(prefs.columnSizing ?? {});

  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>(
    prefs.columnPinning ?? { left: stickyColumns ?? [] },
  );

  useEffect(() => {
    writeTablePrefs(tableId, { columnOrder, columnPinning, columnVisibility, columnSizing });
  }, [tableId, columnOrder, columnPinning, columnVisibility, columnSizing]);

  return {
    state: { columnOrder, columnVisibility, columnSizing, columnPinning },
    onColumnOrderChange: setColumnOrder,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnSizingChange: setColumnSizing,
    onColumnPinningChange: setColumnPinning,
  };
};

/** The column being dragged and the one under it, the column menu, and the scroll area's width. */
const useTableUi = () => {
  const [columnSelectorOpen, setColumnSelectorOpen] = useState(false);
  const [draggingColumnId, setDraggingColumnId] = useState<string | null>(null);
  const [overColumnId, setOverColumnId] = useState<string | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);

  return {
    availableWidth,
    columnSelectorOpen,
    setColumnSelectorOpen,
    draggingColumnId,
    setDraggingColumnId,
    overColumnId,
    setOverColumnId,
    setAvailableWidth,
  };
};

/**
 * A list's table: `columns` over `data`, rows keyed by `id`. With `tableId` the columns' order,
 * pins, widths and visibility stay on this device; `stickyColumns` start pinned to the left.
 */
export const RecordTableProvider = <TData extends { id: string }>({
  children,
  columns,
  data,
  className,
  stickyColumns,
  tableId,
  ref,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  columns: ColumnDef<TData>[];
  data: TData[];
  stickyColumns?: string[];
  tableId?: string;
  ref?: Ref<HTMLDivElement>;
}) => {
  const { state, ...handlers } = useColumnState(tableId, stickyColumns);
  const columnIds = columns.flatMap((column) => (column.id ? [column.id] : []));

  const table = useReactTable({
    data,
    columns,
    defaultColumn: { maxSize: 800 },
    getCoreRowModel: getCoreRowModel(),
    state: { ...state, columnPinning: withStructuralPinned(state.columnPinning, columnIds) },
    columnResizeMode: 'onChange',
    getRowId: (row) => row.id,
    ...handlers,
  });

  const { availableWidth, ...ui } = useTableUi();
  // Read here, in the component the React Compiler skips for `useReactTable` (see TableView).
  const view = buildTableView(table, availableWidth);

  const moveColumn = (activeId: string, overId: string) => {
    if (activeId === overId) return;

    const order = view.columnOrder;

    table.setColumnOrder(arrayMove(order, order.indexOf(activeId), order.indexOf(overId)));
  };

  const value = { ...view, ...ui, moveColumn };

  return (
    <RecordTableContext value={value}>
      <div
        ref={ref}
        {...props}
        className={cn(
          'relative grow-0 basis-full overflow-hidden rounded-lg border-l-4 border-t-4 border-sidebar bg-sidebar',
          className,
        )}
      >
        {children}
      </div>
    </RecordTableContext>
  );
};
