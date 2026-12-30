import { IconCheck, IconLock } from '@tabler/icons-react';
import { cn, Tooltip } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { PipelineStage as Stage } from '~/lib/types.ts';
import type { DealMoves } from './useDealMoves.ts';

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
            'flex size-5 items-center justify-center rounded-full border-2 outline-offset-2 transition focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring/70',
            done
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-background',
            current && 'ring-4 ring-primary/20',
            still ? 'cursor-default' : 'cursor-pointer hover:scale-110',
            !still && !done && 'hover:border-primary/60',
          )}
        >
          {done ? (
            <IconCheck aria-hidden="true" strokeWidth={3} className="size-3" />
          ) : (
            why && <IconLock aria-hidden="true" className="size-3 text-muted-foreground" />
          )}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Content>{stepLabel(stage.name, why)}</Tooltip.Content>
    </Tooltip>
  );
};

/**
 * The pipeline's open stages in order, done up to the deal's own. Won and lost end a deal, so
 * they are the next step's buttons, not steps: a won deal has every step done, a lost one none.
 */
export const DealSteps = ({ deal, stages, disabled, lockOf, onMove }: DealMoves) => {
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
        className="flex min-w-0 items-center overflow-x-auto p-1"
      >
        {steps.map((stage, index) => (
          <li
            key={stage.id}
            className="flex min-w-8 flex-1 items-center last:min-w-0 last:flex-none"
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
                  'mx-1 h-0.5 min-w-1 flex-1 rounded-full',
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
