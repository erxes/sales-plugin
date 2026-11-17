import { useDroppable } from '@dnd-kit/core';
import { IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, cn, Skeleton } from 'erxes-ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { StageDot } from '~/components/StageDot.tsx';
import { useMoney } from '~/lib/format.ts';
import type { DealListInput, Label, Stage } from '~/lib/types.ts';
import { noCursor, useLoadMore } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { DealCard } from './DealCard.tsx';

const PAGE = 30;

export const StageColumn = memo(function StageColumn({
  stage,
  labels,
  filters,
  onOpen,
  onAdd,
}: {
  stage: Stage;
  labels: Label[];
  filters: DealListInput;
  onOpen: (id: string) => void;
  onAdd?: (stageId: string) => void;
}) {
  const { t } = useTranslation('sales');
  const money = useMoney();

  const query = useInfiniteQuery(
    orpc.deals.list.infiniteOptions({
      input: (cursor) => ({ ...filters, stageId: stage.id, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const { setNodeRef, isOver, over } = useDroppable({ id: stage.id });
  const deals = query.data?.pages.flatMap((page) => page.items) ?? [];
  const sentinel = useLoadMore(query);
  const target = isOver || deals.some((deal) => over?.id === `before:${deal.id}`);

  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={cn(
        'flex h-full w-72 shrink-0 flex-col overflow-hidden rounded-xl border-t-3 border-t-(--stage-color) bg-muted/40 transition duration-150',
        target && 'bg-primary/5 inset-ring-2 inset-ring-primary/30',
      )}
      style={{ '--stage-color': stage.color }}
    >
      <header className="flex shrink-0 flex-col gap-0.5 px-3 pt-2.5 pb-2">
        <span className="flex items-center gap-2">
          <StageDot color={stage.color} />
          <span className="truncate text-sm font-semibold">{stage.name}</span>
          <span className="rounded-full bg-background px-1.5 text-xs tabular-nums text-muted-foreground">
            {stage.dealCount}
          </span>
          {onAdd && (
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto size-7"
              aria-label={t('add-deal-to', 'Add a deal to {{stage}}', { stage: stage.name })}
              onClick={() => onAdd(stage.id)}
            >
              <IconPlus className="size-4" />
            </Button>
          )}
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {stage.amounts.map((total) => money(total.amount, total.currency)).join(' · ') || ' '}
        </span>
      </header>
      <div className="styled-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {query.isPending &&
          [0, 1, 2].map((key) => <Skeleton key={key} radius="lg" className="h-20 shrink-0" />)}
        {query.error && <p className="p-2 text-xs text-destructive">{query.error.message}</p>}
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
