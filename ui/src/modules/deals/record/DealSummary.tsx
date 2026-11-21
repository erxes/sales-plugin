import { IconCheck, IconLock, IconSquareCheck } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  cn,
  Skeleton,
  Tooltip,
  type TRecordSlotProps,
  useFormat,
  useRecordPanel,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal, PipelineStage as Stage } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useMoveLock, useStageOptions } from '@/deals/stageMoves.tsx';
import { CHECKLISTS_TAB, stagesFor, useDeal, useDealPipeline } from './dealRecord.ts';
import { useDealMutations } from './useDealMutations.ts';

type Moves = {
  deal: Deal;
  stages: Stage[];
  /** The member may not move the deal. */
  disabled: boolean;
  /** Why the member may not move the deal to a stage, or null when they may. */
  lockOf: (stage: Stage) => string | null;
  onMove: (stageId: string) => void;
};

/** The deal's stage and since when; it opens the pipeline's stages to move the deal to. */
const StageChip = ({ deal, stages, disabled, onMove }: Moves) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const options = useStageOptions(deal.stageId, stages);
  const current = stages.find((stage) => stage.id === deal.stageId);

  return (
    <Picker
      variant="outline"
      label={t('stage', 'Stage')}
      disabled={disabled}
      value={deal.stageId}
      onChange={(stageId) => {
        if (stageId && stageId !== deal.stageId) onMove(stageId);
      }}
      options={options}
      className="h-7 w-auto max-w-full"
      display={
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate font-medium">{current?.name ?? deal.stageName}</span>
          <span
            className="shrink-0 text-xs font-normal text-muted-foreground"
            title={format.dateTime(deal.stageChangedAt)}
          >
            {format.relative(deal.stageChangedAt)}
          </span>
        </span>
      }
    />
  );
};

/** A step's name, and why the deal may not go there when it may not. */
const stepLabel = (name: string, locked: string | null) => (locked ? `${name}: ${locked}` : name);

/**
 * One step: filled and ticked when done, ringed when the deal is in it; a click moves it there.
 * A step the member may not move the deal to shows a lock, and its tooltip says why.
 */
const Step = ({
  stage,
  done,
  current,
  disabled,
  locked,
  onMove,
}: {
  stage: Stage;
  done: boolean;
  current: boolean;
  disabled: boolean;
  locked: string | null;
  onMove: (stageId: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const still = disabled || current || Boolean(locked);
  const why = disabled ? null : locked;

  return (
    <Tooltip>
      <Tooltip.Trigger render={<span className="shrink-0" />}>
        {/* A dot, not a button's look: a plain button with the focus ring Button uses. */}
        <button
          type="button"
          aria-label={
            still
              ? stepLabel(stage.name, why)
              : t('move-to', 'Move to {{name}}', { name: stage.name })
          }
          aria-current={current ? 'step' : undefined}
          aria-disabled={still || undefined}
          onClick={() => {
            if (!still) onMove(stage.id);
          }}
          className={cn(
            'flex size-4 items-center justify-center rounded-full border-2 outline-offset-2 transition focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring/70 @2xl/deal-summary:size-5',
            done
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-background',
            current && 'ring-4 ring-primary/20',
            still ? 'cursor-default' : 'cursor-pointer hover:scale-110',
            !still && !done && 'hover:border-primary/60',
          )}
        >
          {done ? (
            <IconCheck
              aria-hidden="true"
              strokeWidth={3}
              className="size-2.5 @2xl/deal-summary:size-3"
            />
          ) : (
            why && (
              <IconLock
                aria-hidden="true"
                className="size-2.5 text-muted-foreground @2xl/deal-summary:size-3"
              />
            )
          )}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Content>{stepLabel(stage.name, why)}</Tooltip.Content>
    </Tooltip>
  );
};

/**
 * The pipeline's open stages in order, done up to the deal's own. Won and lost end a deal, so
 * they are the header's buttons, not steps: a won deal has every step done, a lost one none.
 */
const Steps = ({ deal, stages, disabled, lockOf, onMove }: Moves) => {
  const { t } = useTranslation('sales');

  const steps = stages.filter(
    (stage) => stage.probability !== 'won' && stage.probability !== 'lost',
  );

  const won = stages.some((stage) => stage.id === deal.stageId && stage.probability === 'won');
  const reached = won ? steps.length - 1 : steps.findIndex((stage) => stage.id === deal.stageId);

  if (steps.length < 2) return null;

  return (
    <Tooltip.Provider>
      <ol
        aria-label={t('stages', 'Stages')}
        className="order-last flex min-w-0 basis-full items-center overflow-x-auto p-1 @2xl/deal-summary:order-none @2xl/deal-summary:flex-1 @2xl/deal-summary:basis-0"
      >
        {steps.map((stage, index) => (
          <li
            key={stage.id}
            className="flex min-w-6 flex-1 items-center last:min-w-0 last:flex-none @2xl/deal-summary:min-w-8"
          >
            <Step
              stage={stage}
              done={index <= reached}
              current={stage.id === deal.stageId}
              disabled={disabled}
              locked={lockOf(stage)}
              onMove={onMove}
            />
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  'mx-0.5 h-0.5 min-w-1 flex-1 rounded-full @2xl/deal-summary:mx-1',
                  index < reached ? 'bg-primary' : 'bg-border',
                )}
              />
            )}
          </li>
        ))}
      </ol>
    </Tooltip.Provider>
  );
};

/** How many of the deal's checklist items are done; a click opens its Checklists tab. */
const ChecklistCount = ({ dealId }: { dealId: string }) => {
  const { t } = useTranslation('sales');
  const panel = useRecordPanel();
  const lists = useQuery(orpc.checklists.list.queryOptions({ input: { dealId } }));
  const total = lists.data?.reduce((sum, list) => sum + list.items.length, 0) ?? 0;
  const checked = lists.data?.reduce((sum, list) => sum + list.checked, 0) ?? 0;

  if (!total) return null;

  const label = t('checklist-progress', '{{checked}} of {{total}} checklist items done', {
    checked,
    total,
  });

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={label}
      title={label}
      disabled={!panel}
      onClick={() => panel?.setTab(CHECKLISTS_TAB)}
    >
      <IconSquareCheck aria-hidden="true" />
      <span className="tabular-nums">
        {checked}/{total}
      </span>
    </Button>
  );
};

/**
 * The strip over the deal's tabs: its stage and since when, the pipeline's steps and its
 * checklists' progress. Narrow, the steps take a row of their own.
 */
export const DealSummary = ({ contentId }: TRecordSlotProps) => {
  const me = useMe();
  const deal = useDeal(contentId);
  const pipeline = useDealPipeline(deal.data);
  const { move } = useDealMutations();
  const lockOf = useMoveLock();

  // The Detail tab shows why the deal or its pipeline didn't load.
  if (deal.error || pipeline.error) return null;

  if (!deal.data || !pipeline.data) return <Skeleton className="m-3 h-7" />;

  // A move shows at once; the deal refetches before the mutation settles.
  const shown = move.isPending ? { ...deal.data, stageId: move.variables.stageId } : deal.data;
  const stages = stagesFor(pipeline.data, deal.data);
  const from = stages.find((stage) => stage.id === shown.stageId);

  const moves = {
    deal: shown,
    stages,
    disabled: !me.can('deal.manage') || move.isPending,
    lockOf: (stage: Stage) => lockOf(from, stage),
    onMove: (stageId: string) => move.mutate({ id: shown.id, stageId }),
  };

  return (
    <div className="@container/deal-summary flex-none border-b">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
        <div className="min-w-0 max-w-full">
          <StageChip {...moves} />
        </div>
        <Steps {...moves} />
        <div className="ml-auto">
          <ChecklistCount dealId={shown.id} />
        </div>
      </div>
    </div>
  );
};
