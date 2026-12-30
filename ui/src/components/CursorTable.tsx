import type { Icon } from '@tabler/icons-react';
import { IconExternalLink } from '@tabler/icons-react';
import {
  Combobox,
  Command,
  Empty,
  Popover,
  RecordLink,
  type RecordRef,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
} from 'erxes-ui';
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
  children,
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
  /** Inside the table's provider: the bar of actions on the selected rows. */
  children?: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  if (error) return <ErrorState error={error} retry={retry} />;

  return (
    <RecordTable.Provider
      columns={columns}
      data={rows}
      stickyColumns={['more', 'checkbox', 'name']}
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
      {children}
    </RecordTable.Provider>
  );
};

/** The name column's cell of a settings row, opening its form. */
export const NameCell = ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => (
  <RecordTableInlineCell>
    <RecordTableInlineCell.Anchor onClick={onOpen}>
      <span className="flex min-w-0 gap-1.5 truncate">{children}</span>
    </RecordTableInlineCell.Anchor>
  </RecordTableInlineCell>
);

/** The name column's cell of a record: its name, a link that opens it in the side panel. */
export const RecordCell = ({ record, children }: { record: RecordRef; children: ReactNode }) => (
  <RecordTableInlineCell>
    <RecordLink record={record} look="chip">
      <span className="truncate">{children}</span>
    </RecordLink>
  </RecordTableInlineCell>
);

/** A read-only cell value in core's cell box. */
export const TextCell = ({ children, align }: { children: ReactNode; align?: 'end' }) => (
  <RecordTableInlineCell className={align === 'end' ? 'justify-end' : undefined}>
    <span className={align === 'end' ? 'truncate tabular-nums' : 'truncate'}>{children}</span>
  </RecordTableInlineCell>
);

/** The row's menu, as core's lists have it: the column picker on top, Open on each row. */
const MoreCell = ({ onOpen }: { onOpen: () => void }) => {
  const { t } = useTranslation('sales');

  return (
    <Popover>
      <Popover.Trigger render={<RecordTable.MoreButton className="h-full w-full" />} />
      <Combobox.Content aria-label={t('row-menu', 'Row actions')}>
        <Command shouldFilter={false}>
          <Command.List>
            <Command.Item value="open" onSelect={onOpen}>
              <IconExternalLink /> {t('open', 'Open')}
            </Command.Item>
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

/** The columns before the name in every core list: the row menu, then the selection. */
export const leadingColumns = <T extends { id: string }>(
  onOpen: (id: string) => void,
): RecordTableColumnDef<T>[] => [
  {
    id: 'more',
    header: () => <RecordTable.ColumnSelector />,
    cell: ({ row }) => <MoreCell onOpen={() => onOpen(row.original.id)} />,
    size: 33,
  },
  RecordTable.checkboxColumnOf<T>(),
];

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
