import {
  IconArchive,
  IconCopy,
  IconDots,
  IconEye,
  IconEyeOff,
  IconTrash,
} from '@tabler/icons-react';
import {
  Button,
  Command,
  Popover,
  Skeleton,
  TextField,
  type TRecordSlotProps,
  useConfirm,
  useOpenRecord,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal } from '~/lib/types.ts';
import { DEAL_TYPE, useDeal } from './dealRecord.ts';
import { useDealMutations } from './useDealMutations.ts';

/**
 * The panel header's title: the deal's name, renamed in place as core renames a company (click,
 * Enter saves, Escape cancels). Its number is a row of the Detail tab, as a customer's code is.
 */
export const DealTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const deal = useDeal(contentId);
  const { update } = useDealMutations();

  if (deal.isPending) return <Skeleton className="h-4 w-32" />;

  if (!deal.data) return <span className="truncate">{deal.error?.message}</span>;

  const { id, name } = deal.data;

  if (!me.can('deal.manage')) return <span className="truncate">{name}</span>;

  return (
    <TextField
      scope={`sales-deal.${id}.name`}
      value={name}
      placeholder={t('name', 'Name')}
      variant="title"
      onSave={(next) => {
        if (next.trim() && next.trim() !== name) update.mutate({ id, name: next.trim() });
      }}
    />
  );
};

/** The menu's items: watch, copy (the copy opens on top), archive or restore, delete. */
const DealMenuItems = ({ deal, close }: { deal: Deal; close: () => void }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const { open } = useOpenRecord();
  const mutations = useDealMutations();
  const { id, name, watcherIds, archivedAt } = deal;
  const watching = Boolean(me.userId && watcherIds.includes(me.userId));

  const run = (action: () => void) => () => {
    close();
    action();
  };

  const copy = () =>
    mutations.copy.mutate(
      { id },
      { onSuccess: (created) => open({ contentType: DEAL_TYPE, contentId: created.id }) },
    );

  const remove = () =>
    void confirm({
      message: t('remove-deal-confirm', 'Delete {{name}}? This cannot be undone.', { name }),
    }).then(() => mutations.remove.mutate({ id }));

  return (
    <Command.Group>
      <Command.Item onSelect={run(() => mutations.watch.mutate({ id, watching: !watching }))}>
        {watching ? <IconEyeOff /> : <IconEye />}
        {watching ? t('unwatch', 'Stop watching') : t('watch', 'Watch')}
      </Command.Item>
      {me.can('deal.manage') && (
        <Command.Item onSelect={run(copy)}>
          <IconCopy />
          {t('copy', 'Copy')}
        </Command.Item>
      )}
      {me.can('deal.archive') && (
        <Command.Item
          onSelect={run(() => (archivedAt ? mutations.restore : mutations.archive).mutate({ id }))}
        >
          <IconArchive />
          {archivedAt ? t('restore', 'Restore') : t('archive', 'Archive')}
        </Command.Item>
      )}
      {me.can('deal.remove') && (
        <Command.Item variant="destructive" onSelect={run(remove)}>
          <IconTrash />
          {t('delete', 'Delete')}
        </Command.Item>
      )}
    </Command.Group>
  );
};

/** The header's menu, drawn as core's contact menu (a command list under the dots). */
export const DealActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const [open, setOpen] = useState(false);
  const deal = useDeal(contentId);

  if (!deal.data) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={t('deal-actions', 'Deal actions')}
            title={t('deal-actions', 'Deal actions')}
          />
        }
      >
        <IconDots className="size-4" />
      </Popover.Trigger>
      <Popover.Content
        variant="flush"
        className="min-w-70"
        align="end"
        side="bottom"
        sideOffset={8}
      >
        <Command>
          <Command.List>
            <DealMenuItems deal={deal.data} close={() => setOpen(false)} />
          </Command.List>
        </Command>
      </Popover.Content>
    </Popover>
  );
};
