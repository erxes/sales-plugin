import { IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  IconTip,
  RecordFacts,
  RecordNextStep,
  Skeleton,
  type TRecordFact,
  type TRecordSlotProps,
  useFormat,
  useMoney,
  useRecordPanel,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNow } from '~/lib/useNow.ts';
import { orpc } from '~/orpc.ts';
import { closeStatusOf } from '@/deals/closeStatus.ts';
import { CHECKLISTS_TAB } from './dealRecord.ts';
import { DealSteps } from './DealSteps.tsx';
import { type DealMoves, useDealMoves } from './useDealMoves.ts';

/** How many of the deal's checklist items are done; a click opens its Checklists tab. */
const useChecklistFact = (dealId: string): TRecordFact | null => {
  const { t } = useTranslation('sales');
  const panel = useRecordPanel();
  const lists = useQuery(orpc.checklists.list.queryOptions({ input: { dealId } }));
  const total = lists.data?.reduce((sum, list) => sum + list.items.length, 0) ?? 0;
  const checked = lists.data?.reduce((sum, list) => sum + list.checked, 0) ?? 0;

  if (!total) return null;

  return {
    label: t('checklists', 'Checklists'),
    value: (
      <button
        type="button"
        aria-label={t('checklist-progress', '{{checked}} of {{total}} checklist items done', {
          checked,
          total,
        })}
        disabled={!panel}
        onClick={() => panel?.setTab(CHECKLISTS_TAB)}
        className="rounded-sm underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-hidden"
      >
        {checked}/{total}
      </button>
    ),
  };
};

/** What it is worth, when it should close, since when it is in its stage, and its checklists. */
const Facts = ({ deal }: Pick<DealMoves, 'deal'>) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const money = useMoney();
  const now = useNow();
  const checklists = useChecklistFact(deal.id);
  const status = closeStatusOf(deal, now);

  const facts: TRecordFact[] = [
    { label: t('amount', 'Amount'), value: money(deal.totalAmount, deal.currency) },
  ];

  if (deal.closeDate) {
    facts.push({
      label: t('close-date', 'Close date'),
      value: format.date(deal.closeDate),
      tone: status === 'overdue' ? 'destructive' : status === 'soon' ? 'warning' : undefined,
    });
  }

  facts.push({
    label: t('in-stage-since', 'In this stage since'),
    value: (
      <time
        dateTime={new Date(deal.stageChangedAt).toISOString()}
        title={format.dateTime(deal.stageChangedAt)}
      >
        {format.relative(deal.stageChangedAt, now)}
      </time>
    ),
  });

  if (checklists) facts.push(checklists);

  return <RecordFacts facts={facts} />;
};

/** Moves the deal to `target`, or shows why the member may not. */
const OutcomeButton = ({
  target,
  usual,
  moves,
  children,
}: {
  target: DealMoves['stages'][number];
  /** The step most deals take: the filled button. */
  usual: boolean;
  moves: DealMoves;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');
  const locked = moves.lockOf(target);

  const button = (
    <Button
      variant={usual ? 'default' : 'outline'}
      size="lg"
      aria-description={locked ?? undefined}
      disabled={moves.disabled || Boolean(locked)}
      title={locked ? undefined : t('move-to', 'Move to {{name}}', { name: target.name })}
      onClick={() => moves.onMove(target.id)}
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

/**
 * Closing the deal, in one of its pipeline's first won or lost stage: both while it is open;
 * once it ended, how and when, and the other end in case it changed.
 */
const Outcome = ({ moves }: { moves: DealMoves }) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const now = useNow();
  const { deal, stages } = moves;
  const ended = stages.find((stage) => stage.id === deal.stageId)?.probability;
  const wonStage = stages.find((stage) => stage.probability === 'won');
  const lostStage = stages.find((stage) => stage.probability === 'lost');
  const when = format.relative(deal.stageChangedAt, now);

  if (!wonStage && !lostStage) return null;

  const won = wonStage && ended !== 'won' && (
    <OutcomeButton target={wonStage} usual={ended !== 'lost'} moves={moves}>
      {t('won', 'Won')}
    </OutcomeButton>
  );

  const lost = lostStage && ended !== 'lost' && (
    <OutcomeButton target={lostStage} usual={false} moves={moves}>
      {t('lost', 'Lost')}
    </OutcomeButton>
  );

  const text =
    ended === 'won'
      ? t('won-when', 'Won {{when}}', { when })
      : ended === 'lost'
        ? t('lost-when', 'Lost {{when}}', { when })
        : t('deal-decided', 'Has the customer decided?');

  return (
    <RecordNextStep text={text} tone={ended === 'won' ? 'success' : 'default'}>
      {won}
      {lost}
    </RecordNextStep>
  );
};

/**
 * Over the deal's fields: its pipeline's steps, its key figures, and closing it as won or lost
 * for a member who may move it.
 */
export const DealSummary = ({ contentId }: TRecordSlotProps) => {
  const { moves, failed, canMove } = useDealMoves(contentId);

  // The Detail tab shows why the deal or its pipeline didn't load.
  if (failed) return null;

  if (!moves) return <Skeleton className="h-16" />;

  return (
    <>
      <DealSteps {...moves} />
      <Facts deal={moves.deal} />
      {canMove && <Outcome moves={moves} />}
    </>
  );
};
