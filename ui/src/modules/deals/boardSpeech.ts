import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Stage } from '~/lib/types.ts';
import { findCachedDeal } from './useBoardMove.ts';

/**
 * What a screen reader hears as a card moves on the board, in the member's language: how to
 * move one, then the deal and where it is by name, not by id.
 */
export const useBoardSpeech = (stages: Stage[]) => {
  const { t } = useTranslation('sales');
  const client = useQueryClient();

  const dealOf = (id: UniqueIdentifier) => findCachedDeal(client, String(id))?.name ?? '';
  const stageOf = (id: string | undefined) => stages.find((stage) => stage.id === id)?.name ?? '';

  // A card's drop zone (`before:<id>`) is above that card, in its stage.
  const placeOf = (id: UniqueIdentifier) => {
    const [kind, cardId] = String(id).split(':');

    if (kind !== 'before') return stageOf(String(id));

    const card = findCachedDeal(client, cardId ?? '');

    return t('drag-place-above', '{{stage}}, above {{deal}}', {
      stage: stageOf(card?.stageId),
      deal: card?.name ?? '',
    });
  };

  const screenReaderInstructions: ScreenReaderInstructions = {
    draggable: t(
      'drag-instructions',
      'To move a deal, press space, then use the arrow keys. Press space again to drop it, or escape to cancel.',
    ),
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('drag-start', 'Picked up {{deal}}.', { deal: dealOf(active.id) }),
    onDragOver: ({ active, over }) => {
      const deal = dealOf(active.id);

      if (!over) return t('drag-away', '{{deal}} is not over a stage.', { deal });

      if (over.id === `before:${String(active.id)}`) {
        return t('drag-home', '{{deal}} is where it was.', { deal });
      }

      return t('drag-over', '{{deal}}: {{place}}.', { deal, place: placeOf(over.id) });
    },
    onDragEnd: ({ active, over }) => {
      const deal = dealOf(active.id);

      if (!over || over.id === `before:${String(active.id)}`) {
        return t('drag-end-home', '{{deal}} stays where it was.', { deal });
      }

      return t('drag-end', '{{deal}} was dropped: {{place}}.', { deal, place: placeOf(over.id) });
    },
    onDragCancel: ({ active }) =>
      t('drag-cancel', 'Moving {{deal}} was cancelled.', { deal: dealOf(active.id) }),
  };

  return { screenReaderInstructions, announcements };
};
