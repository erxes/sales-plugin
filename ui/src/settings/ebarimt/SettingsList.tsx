import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, useConfirm } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState, Loading } from '../../components/States.tsx';
import { useMe } from '../../lib/me.ts';

/** A titled list of settings, with an add button for members who may change them. */
export const SettingsList = ({
  hint,
  addLabel,
  onAdd,
  loading,
  error,
  retry,
  empty,
  children,
}: {
  hint: string;
  addLabel: string;
  onAdd: () => void;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  /** Shown when the list has nothing. */
  empty: string | null;
  children: ReactNode;
}) => {
  const me = useMe();

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <span className="flex items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">{hint}</p>
        {me.can('ebarimt.manage') && (
          <Button size="sm" onClick={onAdd}>
            <IconPlus className="size-4" />
            {addLabel}
          </Button>
        )}
      </span>
      {loading && <Loading />}
      {error && <ErrorState error={error} retry={retry} />}
      {empty && <p className="rounded-xl border p-4 text-sm text-muted-foreground">{empty}</p>}
      {!loading && !error && !empty && (
        <ul className="flex flex-col rounded-xl border">{children}</ul>
      )}
    </div>
  );
};

/** One setting: what it is, a line of detail, then edit and delete. */
export const SettingsRow = ({
  title,
  detail,
  onEdit,
  onRemove,
}: {
  title: string;
  detail: ReactNode;
  onEdit: () => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();

  return (
    <li className="flex items-center gap-2 border-b px-4 py-2.5 last:border-b-0">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </span>
      {me.can('ebarimt.manage') && (
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('edit-named', 'Edit {{name}}', { name: title })}
            onClick={onEdit}
          >
            <IconPencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('remove-named', 'Delete {{name}}', { name: title })}
            onClick={() =>
              void confirm({
                message: t('remove-confirm', 'Delete {{name}}?', { name: title }),
              }).then(onRemove)
            }
          >
            <IconTrash className="size-4" />
          </Button>
        </>
      )}
    </li>
  );
};
