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
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { column, CursorTable, NameCell, TextCell } from './CursorTable.tsx';
import { PageBreadcrumb } from './PageBreadcrumb.tsx';

/** Sales › Settings › the page, and its one primary action. */
export const SettingsHeader = ({
  title,
  icon,
  parent,
  addLabel,
  onAdd,
  children,
}: {
  title: string;
  icon?: Icon;
  /** A level between Settings and the page, such as eBarimt. */
  parent?: { label: string; to?: string; icon?: Icon };
  addLabel?: string;
  /** Shown for members who may add. */
  onAdd?: () => void;
  /** A form page's Save, in place of an add button. */
  children?: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <PageHeader>
      <PageHeader.Start>
        <PageBreadcrumb
          items={[
            { label: t('settings', 'Settings'), to: paths.settingsBoards, icon: IconSettings },
            ...(parent ? [parent] : []),
            { label: title, icon },
          ]}
        />
      </PageHeader.Start>
      {((onAdd && addLabel) || children) && (
        <PageHeader.End>
          {children}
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

/** A row's menu: edit opens it in the side panel, delete asks first. */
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

/** The row menu's column, first as in core's tables. */
const moreColumn = (
  onOpen: (id: string) => void,
  onRemove: (id: string) => void,
): RecordTableColumnDef<SettingsRow> => ({
  id: 'more',
  header: NoHeader,
  size: 36,
  cell: ({ row }) => (
    <RowMenu
      row={row.original}
      onEdit={() => onOpen(row.original.id)}
      onRemove={() => onRemove(row.original.id)}
    />
  ),
});

/**
 * A settings list as core's settings show one: the count above, then a
 * RecordTable whose name opens the record in the side panel and whose `more`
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
  const columns: RecordTableColumnDef<SettingsRow>[] = [
    ...(canChange ? [moreColumn(onOpen, onRemove)] : []),
    column<SettingsRow>('name', nameLabel, FIELD_ICONS.name, 320, (row) =>
      canChange ? (
        <NameCell onOpen={() => onOpen(row.id)}>{row.title}</NameCell>
      ) : (
        <TextCell>{row.title}</TextCell>
      ),
    ),
    column<SettingsRow>('detail', detailLabel, FIELD_ICONS.description, 420, (row) => (
      <TextCell>{row.detail}</TextCell>
    )),
  ];

  return (
    <>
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
    </>
  );
};
