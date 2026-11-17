import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Deal } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Page = { items: Deal[]; nextCursor: string | null };

type Column = InfiniteData<Page>;

/** Loaded stage columns: one stage, or all of them. */
const columnKey = (stageId?: string) =>
  orpc.deals.list.key({ type: 'infinite', input: stageId ? { stageId } : {} });

/** The pages of the columns on screen: one stage, or all of them. */
const shownPages = (client: QueryClient, stageId?: string) =>
  client
    .getQueriesData<Column>({ queryKey: columnKey(stageId), type: 'active' })
    .flatMap(([, cache]) => cache?.pages ?? []);

/** A deal a column on screen holds, such as the card being dragged. */
export const findCachedDeal = (client: QueryClient, id: string) =>
  shownPages(client)
    .flatMap((page) => page.items)
    .find((deal) => deal.id === id);

/**
 * Where a card dropped on `beforeId` shows until the API places it: halfway
 * between that card and the one above it. Dropped on the column itself: after
 * its last card, or undefined while the column has more to load.
 */
export const orderFor = (
  client: QueryClient,
  stageId: string,
  dealId: string,
  beforeId?: string,
) => {
  const pages = shownPages(client, stageId);
  const deals = pages.flatMap((page) => page.items).filter((deal) => deal.id !== dealId);

  if (!beforeId) {
    const last = deals.at(-1);

    return last && !pages.at(-1)?.nextCursor ? last.order + 1 : undefined;
  }

  const at = deals.findIndex((deal) => deal.id === beforeId);
  const target = deals[at];

  if (!target) return undefined;

  const above = deals[at - 1];

  return above ? (above.order + target.order) / 2 : target.order - 1;
};

/** Without an order the card goes last, after the column's last card, as the API places it. */
const moveInCache = async (client: QueryClient, deal: Deal, stageId: string, order?: number) => {
  await client.cancelQueries({ queryKey: columnKey() }, { revert: false });
  client.setQueriesData<Column>({ queryKey: columnKey() }, (cache) =>
    cache
      ? {
          ...cache,
          pages: cache.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.id !== deal.id),
          })),
        }
      : cache,
  );
  client.setQueriesData<Column>({ queryKey: columnKey(stageId) }, (cache) => {
    const last = cache?.pages.at(-1);

    if (!cache || !last || (last.nextCursor && order === undefined)) return cache;

    const lastOrder = cache.pages.flatMap((page) => page.items).at(-1)?.order ?? 0;
    const moved = { ...deal, stageId, order: order ?? lastOrder + 1 };

    const home =
      cache.pages.find((page) => (page.items.at(-1)?.order ?? -Infinity) >= moved.order) ?? last;

    return {
      ...cache,
      pages: cache.pages.map((page) =>
        page === home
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
      onMutate: async ({ id, stageId, beforeId }) => {
        const deal = findCachedDeal(client, id);

        if (deal) {
          await moveInCache(client, deal, stageId, orderFor(client, stageId, id, beforeId));
        }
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
