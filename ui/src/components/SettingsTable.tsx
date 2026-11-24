import {
  type Icon,
  IconDots,
  IconPencil,
  IconPlus,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react';
import {
  Button,
  DropdownMenu,
  PageHeader,
  PageSubHeader,
  type RecordTableColumnDef,
  useConfirm,
} from 'erxes-ui';
import { createContext, type ReactNode, use, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { column, CursorTable, NameCell, TextCell } from './CursorTable.tsx';
import { PageBreadcrumb } from './PageBreadcrumb.tsx';

/**
 * Sales › Settings › the page, and its one primary action. A record's page puts
 * what acts on the whole record (Delete) there instead, as core's portal page does.
 */
export const SettingsHeader = ({
  title,
  icon,
  parent,
  addLabel,
  onAdd,
  actions,
}: {
  title: string;
  icon?: Icon;
  /** A level between Settings and the page, such as eBarimt. */
  parent?: { label: string; to?: string; icon?: Icon };
  addLabel?: string;
  /** Shown for members who may add. */
  onAdd?: () => void;
  actions?: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <PageHeader>
      <PageHeader.Start variant="flush">
        <PageBreadcrumb
          items={[
            { label: t('settings', 'Settings'), to: paths.settingsBoards, icon: IconSettings },
            ...(parent ? [parent] : []),
            { label: title, icon },
          ]}
        />
      </PageHeader.Start>
      {(actions || (onAdd && addLabel)) && (
        <PageHeader.End>
          {actions}
          {onAdd && addLabel && (
            <Button onClick={onAdd}>
              <IconPlus />
              {addLabel}
            </Button>
          )}
        </PageHeader.End>
      )}
    </PageHeader>
  );
};

/** The `more` column has no heading. */
const NoHeader = () => null;

export type SettingsRow = { id: string; title: string; detail: string };

/** A row's menu: edit opens its settings page, delete asks first. */
const RowMenu = ({
  row,
  onEdit,
  onRemove,
}: {
  row: SettingsRow;
  onEdit: () => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('row-actions', '{{name}} actions', { name: row.title })}
          />
        }
      >
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        <DropdownMenu.Item onClick={onEdit}>
          <IconPencil />
          {t('edit', 'Edit')}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          variant="destructive"
          onClick={() =>
            void confirm({
              message: t('remove-confirm', 'Delete {{name}}?', { name: row.title }),
            }).then(onRemove)
          }
        >
          <IconTrash />
          {t('delete', 'Delete')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/**
 * The list's handlers, which its cells read: a page passes new ones on each render, and a column
 * built from them would be a new cell each time, which would close an open row menu.
 */
const RowHandlers = createContext<{
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
}>({ onOpen: () => undefined, onRemove: () => undefined });

const MoreCell = ({ row }: { row: { original: SettingsRow } }) => {
  const { onOpen, onRemove } = use(RowHandlers);

  return (
    <RowMenu
      row={row.original}
      onEdit={() => onOpen(row.original.id)}
      onRemove={() => onRemove(row.original.id)}
    />
  );
};

const NameOf = ({ row }: { row: SettingsRow }) => {
  const { onOpen } = use(RowHandlers);

  return <NameCell onOpen={() => onOpen(row.id)}>{row.title}</NameCell>;
};

/** The row menu's column, first as in core's tables. */
const MORE_COLUMN: RecordTableColumnDef<SettingsRow> = {
  id: 'more',
  header: NoHeader,
  size: 36,
  cell: MoreCell,
};

/**
 * A settings list as core's settings show one: the count above, then a
 * RecordTable whose name opens the entry's settings page and whose `more`
 * column holds edit and delete.
 */
export const SettingsTable = ({
  tableId,
  rows,
  count,
  canChange,
  nameLabel,
  detailLabel,
  onOpen,
  onRemove,
  loading,
  error,
  retry,
  empty,
}: {
  tableId: string;
  rows: SettingsRow[];
  /** The count, as the list words it. */
  count: string;
  canChange: boolean;
  nameLabel: string;
  detailLabel: string;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  /** What the list is for, and the add button. */
  empty: ReactNode;
}) => {
  const handlers = useMemo(() => ({ onOpen, onRemove }), [onOpen, onRemove]);

  const columns: RecordTableColumnDef<SettingsRow>[] = [
    ...(canChange ? [MORE_COLUMN] : []),
    column<SettingsRow>('name', nameLabel, FIELD_ICONS.name, 320, (row) => <NameOf row={row} />),
    column<SettingsRow>('detail', detailLabel, FIELD_ICONS.description, 420, (row) => (
      <TextCell>{row.detail}</TextCell>
    )),
  ];

  return (
    <RowHandlers value={handlers}>
      <PageSubHeader className="items-center">
        <span className="text-sm font-medium text-muted-foreground">{loading ? '' : count}</span>
      </PageSubHeader>
      <CursorTable
        tableId={tableId}
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        retry={retry}
        filtered={false}
        empty={empty}
      />
    </RowHandlers>
  );
};
