import { useDroppable } from '@dnd-kit/core';
import { IconChevronsLeft, IconChevronsRight, IconLock, IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, cn, Skeleton, useMoney } from 'erxes-ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { StageDot } from '~/components/StageDot.tsx';
import type { DealListInput, Label, Stage } from '~/lib/types.ts';
import { noCursor, useLoadMore } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { DealCard } from './DealCard.tsx';

const PAGE = 30;

const COUNT = 'rounded-full bg-background px-1.5 text-xs tabular-nums text-muted-foreground';

/** The stage's name, its deals' count and totals, folding it, and adding a deal to it. */
const ColumnHeader = ({
  stage,
  onFold,
  onAdd,
}: {
  stage: Stage;
  onFold: (stageId: string) => void;
  onAdd?: (stageId: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const money = useMoney();

  return (
    <header className="flex shrink-0 flex-col gap-0.5 px-3 pt-2.5 pb-2">
      <span className="flex items-center gap-2">
        <StageDot color={stage.color} />
        <span className="truncate text-sm font-semibold">{stage.name}</span>
        <span className={COUNT}>{stage.dealCount}</span>
        <span className="ml-auto flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-expanded
            aria-label={t('fold-stage', 'Fold {{stage}}', { stage: stage.name })}
            onClick={() => onFold(stage.id)}
          >
            <IconChevronsLeft className="size-4" />
          </Button>
          {onAdd && (
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t('add-deal-to', 'Add a deal to {{stage}}', { stage: stage.name })}
              onClick={() => onAdd(stage.id)}
            >
              <IconPlus className="size-4" />
            </Button>
          )}
        </span>
      </span>
      <span className="text-xs tabular-nums text-muted-foreground">
        {stage.amounts.map((total) => money(total.amount, total.currency)).join(' · ') || ' '}
      </span>
    </header>
  );
};

const COLUMN =
  'flex h-full shrink-0 flex-col overflow-hidden rounded-xl border-t-3 border-t-(--stage-color) bg-muted/40 transition duration-150';

const TARGET = 'bg-primary/5 inset-ring-2 inset-ring-primary/30';

/**
 * A folded stage: a narrow strip with its name and count, which unfolds on a click. It loads no
 * deals; a card dropped on it still moves there.
 */
export const FoldedColumn = memo(function FoldedColumn({
  stage,
  locked,
  onFold,
}: {
  stage: Stage;
  locked: string | null;
  onFold: (stageId: string) => void;
}) {
  const { t } = useTranslation('sales');
  const { setNodeRef, isOver } = useDroppable({ id: stage.id, disabled: Boolean(locked) });

  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={cn(COLUMN, 'w-11', isOver && TARGET, locked && 'opacity-60')}
      style={{ '--stage-color': stage.color }}
    >
      <button
        type="button"
        aria-expanded={false}
        aria-label={t('unfold-stage', 'Unfold {{stage}}', { stage: stage.name })}
        title={stage.name}
        onClick={() => onFold(stage.id)}
        className="flex min-h-0 flex-1 flex-col items-center gap-2 px-1 pt-2.5 pb-2 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <IconChevronsRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className={COUNT}>{stage.dealCount}</span>
        <span className="text-vertical flex min-h-0 items-center gap-2 text-sm font-semibold">
          <StageDot color={stage.color} />
          <span className="truncate">{stage.name}</span>
        </span>
      </button>
    </section>
  );
});

export const StageColumn = memo(function StageColumn({
  stage,
  locked,
  labels,
  filters,
  onOpen,
  onFold,
  onAdd,
}: {
  stage: Stage;
  /** Why the card being dragged may not come here; null when it may, or nothing drags. */
  locked: string | null;
  labels: Label[];
  filters: DealListInput;
  onOpen: (id: string) => void;
  onFold: (stageId: string) => void;
  onAdd?: (stageId: string) => void;
}) {
  const { t } = useTranslation('sales');

  const query = useInfiniteQuery(
    orpc.deals.list.infiniteOptions({
      input: (cursor) => ({ ...filters, stageId: stage.id, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  // A locked column is no drop target: the board's slot finder skips it, cards and all.
  const { setNodeRef, isOver, over } = useDroppable({ id: stage.id, disabled: Boolean(locked) });
  const deals = query.data?.pages.flatMap((page) => page.items) ?? [];
  const sentinel = useLoadMore(query);
  const target = isOver || deals.some((deal) => over?.id === `before:${deal.id}`);

  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={cn(COLUMN, 'w-72', target && TARGET, locked && 'opacity-60')}
      style={{ '--stage-color': stage.color }}
    >
      <ColumnHeader stage={stage} onFold={onFold} onAdd={onAdd} />
      <div className="styled-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {/* Said, not a tooltip: a pointer that is dragging a card hovers nothing. */}
        {locked && (
          <p className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dashed bg-background px-2.5 py-2 text-xs text-muted-foreground">
            <IconLock aria-hidden="true" className="size-3.5 shrink-0" />
            {locked}
          </p>
        )}
        {query.isPending &&
          [0, 1, 2].map((key) => <Skeleton key={key} radius="lg" className="h-20 shrink-0" />)}
        {query.error && <p className="p-2 text-xs text-destructive-text">{query.error.message}</p>}
        {deals.map((deal) => (
          <DealCard key={deal.id} deal={deal} labels={labels} onOpen={onOpen} />
        ))}
        {isOver && deals.length > 0 && <span className="h-0.5 shrink-0 rounded bg-primary" />}
        {!query.isPending && !deals.length && (
          <div className="flex h-20 shrink-0 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
            {isOver ? t('drop-here', 'Drop here') : t('no-deals', 'No deals')}
          </div>
        )}
        <div ref={sentinel} className="h-px shrink-0" />
        {query.isFetchingNextPage && <Skeleton radius="lg" className="h-20 shrink-0" />}
      </div>
    </section>
  );
});
