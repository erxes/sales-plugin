import type { Icon } from '@tabler/icons-react';
import { Button, Empty, RecordTable, type RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState } from './States.tsx';

/**
 * A list as core's lists show it: erxes-ui's RecordTable with the name column
 * sticky, loading the next page as it scrolls, and `empty` when there is
 * nothing (a filtered list says nothing matches).
 */
export const CursorTable = <T extends { id: string }>({
  tableId,
  columns,
  rows,
  loading,
  error,
  retry,
  hasNextPage = false,
  fetchNextPage,
  filtered,
  empty,
}: {
  /** Where RecordTable keeps this list's column settings. */
  tableId: string;
  columns: RecordTableColumnDef<T>[];
  rows: T[];
  loading: boolean;
  error: Error | null;
  retry: () => void;
  hasNextPage?: boolean;
  fetchNextPage?: () => void;
  filtered: boolean;
  /** What the list is for, and the add button, when there is nothing yet. */
  empty: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  if (error) return <ErrorState error={error} retry={retry} />;

  return (
    <RecordTable.Provider
      columns={columns}
      data={rows}
      stickyColumns={['name']}
      className="m-3"
      tableId={tableId}
    >
      <RecordTable.CursorProvider dataLength={rows.length} hasNextPage={hasNextPage}>
        <RecordTable>
          <RecordTable.Header />
          <RecordTable.Body>
            {loading ? <RecordTable.RowSkeleton rows={8} /> : <RecordTable.RowList />}
            {fetchNextPage && <RecordTable.CursorForwardSkeleton handleFetchMore={fetchNextPage} />}
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.CursorProvider>
      {!loading && rows.length === 0 && (
        <div className="absolute inset-x-0 top-1/4">
          {filtered ? (
            <Empty>
              <Empty.Header>
                <Empty.Title>{t('no-matches-title', 'Nothing matches these filters')}</Empty.Title>
              </Empty.Header>
            </Empty>
          ) : (
            empty
          )}
        </div>
      )}
    </RecordTable.Provider>
  );
};

/** The name column's cell: the record's name, opening it in the side panel. */
export const NameCell = ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => (
  <Button variant="ghost" className="w-full justify-start" onClick={onOpen}>
    <span className="flex min-w-0 gap-1.5 truncate">{children}</span>
  </Button>
);

/** A plain cell value with the table's padding. */
export const TextCell = ({ children, align }: { children: ReactNode; align?: 'end' }) => (
  <span
    className={
      align === 'end' ? 'block truncate px-2 text-right tabular-nums' : 'block truncate px-2'
    }
  >
    {children}
  </span>
);

/** A column: its id, its header with the field's icon, its width, and the cell a row shows. */
export const column = <T extends object>(
  id: string,
  label: string,
  icon: Icon,
  size: number,
  cell: (row: T) => ReactNode,
): RecordTableColumnDef<T> => ({
  id,
  header: () => <RecordTable.InlineHead icon={icon} label={label} />,
  size,
  cell: ({ row }) => cell(row.original),
});
