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
  DropdownMenu,
  Input,
  Skeleton,
  type TRecordSlotProps,
  useConfirm,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { DEAL_TYPE, useDeal } from './dealRecord.ts';
import { useDealMutations } from './useDealMutations.ts';

/** The panel header's title: the deal's number, then its name, renamed in place. */
export const DealTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const deal = useDeal(contentId);
  const { update } = useDealMutations();

  if (deal.isPending) return <Skeleton className="h-4 w-32" />;

  if (!deal.data) return <span className="truncate">{deal.error?.message}</span>;

  const { id, name, number } = deal.data;

  return (
    <span className="flex min-w-0 items-center gap-2">
      {number && <span className="shrink-0 text-muted-foreground">{number}</span>}
      <Input
        key={name}
        aria-label={t('name', 'Name')}
        defaultValue={name}
        disabled={!me.can('deal.manage')}
        variant="flush"
        className="h-7 min-w-0"
        onBlur={(event) => {
          const next = event.target.value.trim();

          if (next && next !== name) update.mutate({ id, name: next });
        }}
      />
    </span>
  );
};

/** The header's menu: watch, copy (the copy opens on top), archive or restore, delete. */
export const DealActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const { open } = useOpenRecord();
  const deal = useDeal(contentId);
  const mutations = useDealMutations();

  if (!deal.data) return null;

  const { id, name, watcherIds, archivedAt } = deal.data;
  const watching = Boolean(me.userId && watcherIds.includes(me.userId));

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button variant="ghost" size="icon" aria-label={t('deal-actions', 'Deal actions')} />
        }
      >
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item onClick={() => mutations.watch.mutate({ id, watching: !watching })}>
          {watching ? <IconEyeOff /> : <IconEye />}
          {watching ? t('unwatch', 'Stop watching') : t('watch', 'Watch')}
        </DropdownMenu.Item>
        {me.can('deal.manage') && (
          <DropdownMenu.Item
            onClick={() =>
              mutations.copy.mutate(
                { id },
                { onSuccess: (copy) => open({ contentType: DEAL_TYPE, contentId: copy.id }) },
              )
            }
          >
            <IconCopy />
            {t('copy', 'Copy')}
          </DropdownMenu.Item>
        )}
        {me.can('deal.archive') && (
          <DropdownMenu.Item
            onClick={() => (archivedAt ? mutations.restore : mutations.archive).mutate({ id })}
          >
            <IconArchive />
            {archivedAt ? t('restore', 'Restore') : t('archive', 'Archive')}
          </DropdownMenu.Item>
        )}
        {me.can('deal.remove') && (
          <DropdownMenu.Item
            variant="destructive"
            onClick={() =>
              void confirm({
                message: t('remove-deal-confirm', 'Delete {{name}}? This cannot be undone.', {
                  name,
                }),
              }).then(() => mutations.remove.mutate({ id }))
            }
          >
            <IconTrash />
            {t('delete', 'Delete')}
          </DropdownMenu.Item>
        )}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
