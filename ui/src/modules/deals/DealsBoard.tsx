import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cn, Skeleton, storedFamily } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useCallback, useState } from 'react';
import { z } from 'zod';
import { ErrorState } from '~/components/States.tsx';
import type { Deal, DealListInput, Label } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { CARD, CardBody, CardContacts } from './DealCard.tsx';
import { glideToCard, pointerSlot } from './boardDrag.ts';
import { useBoardSortList } from './boardSpeech.ts';
import { FoldedColumn, StageColumn } from './StageColumn.tsx';
import { useMoveLock } from './stageMoves.tsx';
import { findCachedDeal, orderFor, useBoardMove } from './useBoardMove.ts';

/** The stages folded on each pipeline's board, kept in this browser. */
const foldedStages = storedFamily({
  key: 'erxes:sales:folded-stages',
  schema: z.array(z.string().max(200)).max(500),
  initial: [],
});

/** The stages folded on the pipeline's board, and folding or unfolding one. */
const useFoldedStages = (pipelineId: string) => {
  const [folded, setFolded] = useAtom(foldedStages(pipelineId));

  const toggle = useCallback(
    (stageId: string) =>
      setFolded((now) =>
        now.includes(stageId) ? now.filter((id) => id !== stageId) : [...now, stageId],
      ),
    [setFolded],
  );

  return { folded, toggle };
};

const useBoardSensors = () =>
  useSensors(
    // A click opens the deal; only a real drag moves it.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

/** `before:<id>` is a card's drop zone; any other id is a stage's. */
const targetOf = (overId: string) =>
  overId.startsWith('before:') ? { beforeId: overId.slice('before:'.length) } : { stageId: overId };

/** The card being dragged, and the move its drop makes. */
const useCardDrag = () => {
  const client = useQueryClient();
  const move = useBoardMove();
  const [dragging, setDragging] = useState<Deal | null>(null);

  const onDragStart = ({ active }: DragStartEvent) =>
    setDragging(findCachedDeal(client, String(active.id)) ?? null);

  const onDragEnd = ({ over }: DragEndEvent) => {
    setDragging(null);

    if (!dragging || !over) return;

    const target = targetOf(String(over.id));

    if (target.beforeId === dragging.id) return;

    const beforeDeal = target.beforeId ? findCachedDeal(client, target.beforeId) : undefined;
    const stageId = target.stageId ?? beforeDeal?.stageId;

    if (!stageId) return;

    // Dropped on its own column while more is to load: the card has nowhere to show.
    if (
      stageId === dragging.stageId &&
      orderFor(client, stageId, dragging.id, target.beforeId) === undefined
    ) {
      return;
    }

    move.mutate({
      id: dragging.id,
      stageId,
      ...(target.beforeId && { beforeId: target.beforeId }),
    });
  };

  return {
    dragging,
    dropAnimation: glideToCard(
      () => client.isMutating({ mutationKey: orpc.deals.move.mutationKey() }) > 0,
    ),
    onDragStart,
    onDragEnd,
    onDragCancel: () => setDragging(null),
  };
};

/**
 * A pipeline's deals as a board, one column per stage: drag a card to where it
 * goes, in its own stage or another. The card lands at once. A stage folds to a narrow strip
 * and stays folded in this browser.
 */
export const DealsBoard = ({
  pipelineId,
  labels,
  filters,
  onOpen,
  onAdd,
}: {
  pipelineId: string;
  labels: Label[];
  filters: DealListInput;
  onOpen: (id: string) => void;
  onAdd?: (stageId: string) => void;
}) => {
  const stages = useQuery(orpc.stages.list.queryOptions({ input: { pipelineId } }));
  const sensors = useBoardSensors();
  const { dragging, dropAnimation, ...handlers } = useCardDrag();
  const sortList = useBoardSortList(stages.data ?? []);
  const lockOf = useMoveLock();
  const { folded, toggle } = useFoldedStages(pipelineId);
  // While a card drags, the stages it may not go to refuse it.
  const from = stages.data?.find((stage) => stage.id === dragging?.stageId);

  if (stages.error) return <ErrorState error={stages.error} retry={() => void stages.refetch()} />;

  if (stages.isPending) {
    return (
      <div className="flex min-h-0 flex-1 gap-3 p-3">
        {[0, 1, 2, 3].map((key) => (
          <Skeleton key={key} className="h-full w-72 shrink-0" />
        ))}
      </div>
    );
  }

  return (
    <DndContext {...sortList} sensors={sensors} collisionDetection={pointerSlot} {...handlers}>
      <div
        className={cn(
          'flex min-h-0 flex-1 gap-3 overflow-x-auto p-3',
          dragging && 'cursor-grabbing',
        )}
      >
        {stages.data.map((stage) =>
          folded.includes(stage.id) ? (
            <FoldedColumn
              key={stage.id}
              stage={stage}
              locked={lockOf(from, stage)}
              onFold={toggle}
            />
          ) : (
            <StageColumn
              key={stage.id}
              stage={stage}
              locked={lockOf(from, stage)}
              labels={labels}
              filters={filters}
              onOpen={onOpen}
              onFold={toggle}
              onAdd={onAdd}
            />
          ),
        )}
      </div>
      <DragOverlay dropAnimation={dropAnimation}>
        {dragging && (
          <div
            className={cn(CARD, 'w-68 rotate-2 cursor-grabbing shadow-lg ring-1 ring-primary/20')}
          >
            <CardBody deal={dragging} labels={labels} />
            <CardContacts deal={dragging} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
};
