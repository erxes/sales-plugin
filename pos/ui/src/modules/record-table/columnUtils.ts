import type { Column, Table } from '@tanstack/react-table';

/** The row actions and the selection checkbox: never hidden, moved or resized. */
const STRUCTURAL_COLUMN_IDS = new Set(['more', 'checkbox']);

export const isStructuralColumn = (columnId: string) => STRUCTURAL_COLUMN_IDS.has(columnId);

const isFixedWidthColumn = <TData>(column: Column<TData>) =>
  column.columnDef.enableResizing === false ||
  isStructuralColumn(column.id) ||
  Boolean(column.getIsPinned());

/** Each column's width: resizable ones share the room `availableWidth` leaves, by their size. */
export const getColumnWidths = <TData>(table: Table<TData>, availableWidth: number) => {
  const headers = table.getFlatHeaders();
  let flexWidth = 0;

  for (const header of headers)
    if (!isFixedWidthColumn(header.column)) flexWidth += header.getSize();

  const extraWidth = flexWidth ? Math.max(0, availableWidth - table.getTotalSize()) : 0;
  const columnWidths = new Map<string, number>();
  let tableWidth = 0;

  for (const header of headers) {
    const size = header.getSize();

    const width = isFixedWidthColumn(header.column)
      ? size
      : Math.floor(size + (extraWidth * size) / flexWidth);

    columnWidths.set(header.column.id, width);
    tableWidth += width;
  }

  return { columnWidths, tableWidth };
};

export const arrayMove = <T>(items: T[], from: number, to: number) => {
  const next = [...items];
  const [moved] = next.splice(from, 1);

  if (moved !== undefined) next.splice(to, 0, moved);

  return next;
};
