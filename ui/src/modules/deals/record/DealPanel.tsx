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
  useRecordPanel,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactLinks } from '~/components/Contact.tsx';
import { Picker } from '~/components/Picker.tsx';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal } from '~/lib/types.ts';
import { useStageOptions } from '@/deals/stageMoves.tsx';
import { DEAL_TYPE, useDeal } from './dealRecord.ts';
import { type DealMoves, useDealMoves } from './useDealMoves.ts';
import { useDealMutations } from './useDealMutations.ts';

/**
 * The heading: the deal's name, renamed in place as core renames a company (click,
 * Enter saves, Escape cancels).
 */
export const DealTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const deal = useDeal(contentId);
  const { update } = useDealMutations();

  if (deal.isPending) return <Skeleton className="h-6 w-40" />;

  if (!deal.data) return deal.error?.message;

  const { id, name } = deal.data;

  if (!me.can('deal.manage')) return name;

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

/** The deal's stage; it opens the pipeline's stages to move the deal to. */
const DealStage = ({
  deal,
  stages,
  disabled,
  onMove,
}: Pick<DealMoves, 'deal' | 'stages' | 'disabled' | 'onMove'>) => {
  const { t } = useTranslation('sales');
  const options = useStageOptions(deal.stageId, stages);

  return (
    <Picker
      variant="outline"
      className="w-auto max-w-full"
      label={t('stage', 'Stage')}
      disabled={disabled}
      value={deal.stageId}
      onChange={(stageId) => stageId && onMove(stageId)}
      options={options}
    />
  );
};

/** The menu's items: watch, copy (the copy opens on top), archive or restore, delete. */
const DealMenuItems = ({ deal, close }: { deal: Deal; close: () => void }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const { open } = useOpenRecord();
  const panel = useRecordPanel();
  // Deleted, the deal leaves the panel (or its own page).
  const mutations = useDealMutations(() => panel?.dismiss());
  const { id, name, watcherIds, archivedAt } = deal;
  const watching = Boolean(me.userId && watcherIds.includes(me.userId));

  const run = (action: () => void) => () => {
    close();
    action();
  };

  // The menu has closed by the time the copy is made, so its promise opens it: a mutate
  // callback doesn't run once its component is gone. A failure shows in the hook's toast.
  const copy = () =>
    void mutations.copy.mutateAsync({ id }).then(
      (created) => open({ contentType: DEAL_TYPE, contentId: created.id }),
      () => undefined,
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

/** Under the name: the deal's number, its stage to change, and whom it is for, one click away. */
export const DealSubtitle = ({ contentId }: TRecordSlotProps) => {
  const { moves } = useDealMoves(contentId);

  if (!moves) return null;

  const { deal, stages, disabled, onMove } = moves;

  return (
    <>
      {deal.number && <span className="text-muted-foreground tabular-nums">{deal.number}</span>}
      <DealStage deal={deal} stages={stages} disabled={disabled} onMove={onMove} />
      <ContactLinks customerId={deal.customerId} companyId={deal.companyId} />
    </>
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
            aria-label={t('deal-actions', 'Deal actions')}
            title={t('deal-actions', 'Deal actions')}
          />
        }
      >
        <IconDots />
      </Popover.Trigger>
      <Popover.Content
        variant="flush"
        aria-label={t('deal-actions', 'Deal actions')}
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
