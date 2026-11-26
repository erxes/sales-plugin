import { flexRender, type Column, type Header, type Table } from '@tanstack/react-table';
import { isValidElement, type ReactNode } from 'react';
import { getColumnWidths, isStructuralColumn } from './columnUtils';

type Pinned = false | 'left' | 'right';

/** Where a column sits: its width, and its offset from the left when pinned there. */
type Placement = { width: number; pinned: Pinned; left: number | undefined };

export type HeadView = Placement & {
  id: string;
  content: ReactNode;
  size: number;
  structural: boolean;
  resizing: boolean;
  onResize: (event: unknown) => void;
  onResetSize: () => void;
};

type CellView = Placement & { id: string; content: ReactNode };

type RowView = { id: string; selected: boolean; cells: CellView[] };

export type ColumnView = {
  id: string;
  label: string;
  visible: boolean;
  pinned: boolean;
  setVisible: (visible: boolean) => void;
  togglePin: () => void;
};

/**
 * What the table shows, read off TanStack's table in the provider: the React Compiler skips the
 * component that calls `useReactTable`, so its children get plain values that change with the
 * state, never the table object that stays the same.
 */
export type TableView = {
  headers: HeadView[];
  rows: RowView[];
  columns: ColumnView[];
  visibleColumnIds: string[];
  columnOrder: string[];
  tableWidth: number;
};

/**
 * The column's name for the column menu: its header text, or `InlineHead`'s label. A hidden
 * column has no header of its own, so its template renders with a shown one's context and its
 * own column.
 */
const columnLabel = <TData>(headers: Header<TData, unknown>[], column: Column<TData>) => {
  const template = column.columnDef.header;
  const header = headers.find((item) => item.column.id === column.id) ?? headers[0];

  if (typeof template === 'string') return template;

  if (typeof template !== 'function' || !header) return column.id;

  const node: unknown = template({ ...header.getContext(), column });

  if (isValidElement<{ label?: unknown }>(node) && typeof node.props.label === 'string')
    return node.props.label;

  return column.id;
};

export const buildTableView = <TData>(table: Table<TData>, availableWidth: number): TableView => {
  const { columnWidths, tableWidth } = getColumnWidths(table, availableWidth);
  const leafHeaders = table.getLeafHeaders();

  const place = (column: Column<TData>): Placement => {
    const pinned = column.getIsPinned();

    return {
      width: columnWidths.get(column.id) ?? column.getSize(),
      pinned,
      left: pinned === 'left' ? column.getStart('left') : undefined,
    };
  };

  return {
    headers: leafHeaders.map((header) => ({
      ...place(header.column),
      id: header.column.id,
      content: header.isPlaceholder
        ? null
        : flexRender(header.column.columnDef.header, header.getContext()),
      size: header.getSize(),
      structural: isStructuralColumn(header.column.id),
      resizing: header.column.getIsResizing(),
      onResize: header.getResizeHandler(),
      onResetSize: () => header.column.resetSize(),
    })),
    rows: table.getRowModel().rows.map((row) => ({
      id: row.id,
      selected: row.getIsSelected(),
      cells: row.getVisibleCells().map((cell) => ({
        ...place(cell.column),
        id: cell.id,
        content: flexRender(cell.column.columnDef.cell, cell.getContext()),
      })),
    })),
    columns: table
      .getAllLeafColumns()
      .filter((column) => !isStructuralColumn(column.id))
      .map((column) => ({
        id: column.id,
        label: columnLabel(leafHeaders, column),
        visible: column.getIsVisible(),
        pinned: Boolean(column.getIsPinned()),
        setVisible: (visible: boolean) => column.toggleVisibility(visible),
        togglePin: () => column.pin(column.getIsPinned() ? false : 'left'),
      })),
    visibleColumnIds: table.getVisibleLeafColumns().map((column) => column.id),
    columnOrder: table.getAllLeafColumns().map((column) => column.id),
    tableWidth,
  };
};
