import {
  IconArchive,
  IconCopy,
  IconDots,
  IconEye,
  IconEyeOff,
  IconLock,
  IconTrash,
} from '@tabler/icons-react';
import {
  Button,
  Command,
  IconTip,
  Popover,
  Skeleton,
  TextField,
  type TRecordSlotProps,
  useConfirm,
  useOpenRecord,
  useRecordPanel,
} from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal, PipelineStage } from '~/lib/types.ts';
import { useMoveLock } from '@/deals/stageMoves.tsx';
import { DEAL_TYPE, stagesFor, useDeal, useDealPipeline } from './dealRecord.ts';
import { useDealMutations } from './useDealMutations.ts';

/**
 * The panel header's title: the deal's name, renamed in place as core renames a company (click,
 * Enter saves, Escape cancels).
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

/** Won reads as the good end, lost as the bad one. */
const OUTCOME_TONES = { won: 'primary', lost: 'destructive' } as const;

/**
 * Moves the deal to its pipeline's first `probability` stage. While the deal is in such a stage
 * the button reads as pressed and does nothing.
 */
const OutcomeButton = ({
  deal,
  stages,
  probability,
  pending,
  onMove,
  children,
}: {
  deal: Deal;
  stages: PipelineStage[];
  probability: keyof typeof OUTCOME_TONES;
  pending: boolean;
  onMove: (stageId: string) => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');
  const lockOf = useMoveLock();
  const target = stages.find((stage) => stage.probability === probability);

  const reached = stages.some(
    (stage) => stage.id === deal.stageId && stage.probability === probability,
  );

  if (!target) return null;

  // Pressed, a click does nothing, so nothing is locked.
  const from = stages.find((stage) => stage.id === deal.stageId);
  const locked = reached ? null : lockOf(from, target);

  const button = (
    <Button
      variant={reached ? 'secondary' : 'outline'}
      size="sm"
      aria-pressed={reached}
      aria-description={locked ?? undefined}
      disabled={pending || Boolean(locked)}
      title={
        reached || locked ? undefined : t('move-to', 'Move to {{name}}', { name: target.name })
      }
      tone={OUTCOME_TONES[probability]}
      onClick={() => {
        if (!reached) onMove(target.id);
      }}
    >
      {locked && <IconLock aria-hidden="true" />}
      {children}
    </Button>
  );

  // A disabled button takes no pointer, so the span around it shows why.
  return locked ? (
    <IconTip label={locked}>
      <span className="flex">{button}</span>
    </IconTip>
  ) : (
    button
  );
};

/** Won and Lost, for a member who may move the deal, when its pipeline has those stages. */
const Outcomes = ({ deal }: { deal: Deal }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const pipeline = useDealPipeline(deal);
  const { move } = useDealMutations();

  if (!me.can('deal.manage') || !pipeline.data) return null;

  const common = {
    deal,
    stages: stagesFor(pipeline.data, deal),
    pending: move.isPending,
    onMove: (stageId: string) => move.mutate({ id: deal.id, stageId }),
  };

  return (
    <>
      <OutcomeButton {...common} probability="won">
        {t('won', 'Won')}
      </OutcomeButton>
      <OutcomeButton {...common} probability="lost">
        {t('lost', 'Lost')}
      </OutcomeButton>
    </>
  );
};

/**
 * The header's actions: the deal's number (the Detail tab has it while the panel is narrow),
 * Won and Lost, then the menu, drawn as core's contact menu (a command list under the dots).
 */
export const DealActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const [open, setOpen] = useState(false);
  const deal = useDeal(contentId);

  if (!deal.data) return null;

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {deal.data.number && (
        <span className="hidden truncate font-mono text-xs text-muted-foreground @lg/record-panel:inline">
          #{deal.data.number}
        </span>
      )}
      <Outcomes deal={deal.data} />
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
    </div>
  );
};
