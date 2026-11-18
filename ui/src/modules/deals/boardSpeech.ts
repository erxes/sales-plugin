import type { UniqueIdentifier } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { useSortList } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Stage } from '~/lib/types.ts';
import { findCachedDeal } from './useBoardMove.ts';

/**
 * The board's `DndContext` id and what a screen reader hears as a card moves, in the member's
 * language: erxes-ui's instructions and announcements, naming the deal and where it is by name,
 * not by id.
 */
export const useBoardSortList = (stages: Stage[]) => {
  const { t } = useTranslation('sales');
  const client = useQueryClient();

  const stageOf = (id: string | undefined) => stages.find((stage) => stage.id === id)?.name ?? '';

  // A card is its deal; a card's drop zone (`before:<id>`) is above that card, in its stage.
  const nameOf = (id: UniqueIdentifier) => {
    const [kind, cardId] = String(id).split(':');

    if (kind !== 'before') return findCachedDeal(client, String(id))?.name ?? stageOf(String(id));

    const card = findCachedDeal(client, cardId ?? '');

    return t('drag-place-above', '{{stage}}, above {{deal}}', {
      stage: stageOf(card?.stageId),
      deal: card?.name ?? '',
    });
  };

  return useSortList(nameOf);
};
