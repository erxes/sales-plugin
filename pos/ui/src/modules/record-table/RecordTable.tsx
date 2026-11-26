import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { RecordTableColumnSelector } from './RecordTableColumnSelector';
import { RecordTableHeader } from './RecordTableHeader';
import { RecordTableInlineHead, RecordTableMoreButton } from './RecordTableInline';
import { RecordTableProvider } from './RecordTableProvider';
import { useRecordTable } from './recordTableContext';
import { RecordTableRow, RecordTableRowList, RecordTableRowSkeleton } from './RecordTableRows';
import { RecordTableScroll } from './RecordTableScroll';
import { Table, TableBody } from './Table';

/** The `<table>`, as wide as its columns. */
const RecordTableRoot = ({ className, style, ...props }: HTMLAttributes<HTMLTableElement>) => {
  const { tableWidth } = useRecordTable();

  return (
    <Table
      className={cn('leading-none', className)}
      style={{ width: tableWidth, ...style }}
      {...props}
    />
  );
};

/**
 * A list as erxes 3.0 shows it: `RecordTable.Provider` (columns and data) around a
 * `RecordTable.Scroll` that holds the `RecordTable` with its `Header` and a `Body` of `RowList`
 * or `RowSkeleton`.
 */
export const RecordTable = Object.assign(RecordTableRoot, {
  Provider: RecordTableProvider,
  Scroll: RecordTableScroll,
  Header: RecordTableHeader,
  Body: TableBody,
  Row: RecordTableRow,
  RowList: RecordTableRowList,
  RowSkeleton: RecordTableRowSkeleton,
  InlineHead: RecordTableInlineHead,
  MoreButton: RecordTableMoreButton,
  ColumnSelector: RecordTableColumnSelector,
});
