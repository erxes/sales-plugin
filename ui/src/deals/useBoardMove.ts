import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Deal } from '../lib/types.ts';
import { orpc } from '../orpc.ts';

type Page = { items: Deal[]; nextCursor: string | null };

type Column = InfiniteData<Page>;

/** Loaded stage columns: one stage, or all of them. */
const columnKey = (stageId?: string) =>
  orpc.deals.list.key({ type: 'infinite', input: stageId ? { stageId } : {} });

/** A deal some loaded column holds, such as the card being dragged. */
export const findCachedDeal = (client: QueryClient, id: string) =>
  client
    .getQueriesData<Column>({ queryKey: columnKey() })
    .flatMap(([, cache]) => cache?.pages ?? [])
    .flatMap((page) => page.items)
    .find((deal) => deal.id === id);

/** The deals loaded in a stage, in the board's order. */
const loadedIn = (client: QueryClient, stageId: string) =>
  client
    .getQueriesData<Column>({ queryKey: columnKey(stageId) })
    .flatMap(([, cache]) => cache?.pages ?? [])
    .flatMap((page) => page.items);

/**
 * Where a card dropped on `beforeId` goes: halfway between that card and the
 * one above it. Dropped on the column itself: last.
 */
export const orderFor = (
  client: QueryClient,
  stageId: string,
  dealId: string,
  beforeId?: string,
) => {
  const deals = loadedIn(client, stageId).filter((deal) => deal.id !== dealId);
  const at = beforeId ? deals.findIndex((deal) => deal.id === beforeId) : -1;
  const target = deals[at];

  if (!target) return undefined;

  const above = deals[at - 1];

  return above ? (above.order + target.order) / 2 : target.order - 1;
};

const moveInCache = async (client: QueryClient, deal: Deal, stageId: string, order?: number) => {
  const moved = { ...deal, stageId, order: order ?? Number.MAX_SAFE_INTEGER };

  await client.cancelQueries({ queryKey: columnKey() }, { revert: false });
  client.setQueriesData<Column>({ queryKey: columnKey() }, (cache) => {
    if (!cache) return cache;

    const pages = cache.pages.map((page) => ({
      ...page,
      items: page.items.filter((item) => item.id !== deal.id),
    }));

    const inTarget = cache.pages.some((page) =>
      page.items.some((item) => item.stageId === stageId),
    );

    const last = pages.at(-1);

    if (!inTarget || !last || (last.nextCursor && order === undefined)) return { ...cache, pages };

    return {
      ...cache,
      pages: pages.map((page, index) =>
        index === pages.length - 1
          ? { ...page, items: [...page.items, moved].toSorted((a, b) => a.order - b.order) }
          : page,
      ),
    };
  });
};

/** Moves a dragged deal: the card lands at once, then the board reloads its counts. */
export const useBoardMove = () => {
  const client = useQueryClient();
  const { t } = useTranslation('sales');

  return useMutation(
    orpc.deals.move.mutationOptions({
      onMutate: async ({ id, stageId, order }) => {
        const deal = findCachedDeal(client, id);

        if (deal) await moveInCache(client, deal, stageId, order);
      },
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('move-failed', 'The deal did not move'),
          description: error.message,
        }),
      onSettled: () =>
        Promise.all([
          client.invalidateQueries({ queryKey: orpc.deals.key() }),
          client.invalidateQueries({ queryKey: orpc.stages.key() }),
        ]),
    }),
  );
};
