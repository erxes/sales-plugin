import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { endOfDay, startOfDay, subDays } from 'date-fns';
import { z } from 'zod';
import { toast } from '@/components/ui/use-toast';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { orpc } from '@/lib/orpc';
import { parseDateRange } from '@/modules/filter/date-filter/parseDateRange';
import { COVER_STATUSES } from './CoverStatus';

/** The list's filters in the URL: the days the cash-ups ended in, and their status. */
export const CoverFilters = z.object({
  created: z.string(),
  status: z.enum(COVER_STATUSES),
});

export const COVERS_FILTER_ID = 'covers';

const DEFAULT_DAYS = 15;
const PER_PAGE = 50;

/**
 * Asks erxes, off to the side, for the cash-ups the office sent back, so the list shows at once
 * even offline. One sent back opens again in the list, to be corrected and confirmed.
 */
const useSentBack = () => {
  const queryClient = useQueryClient();

  useQuery({
    queryKey: ['covers-sent-back'],
    queryFn: async () => {
      const { reopened } = await orpc.covers.reopen.call();

      if (reopened) {
        toast({
          variant: 'warning',
          description: `Оффисоос ${reopened} хаалт буцаагдлаа: засаад дахин баталгаажуулна уу`,
        });
        await queryClient.invalidateQueries({ queryKey: orpc.covers.list.key() });
      }

      return reopened;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
};

/**
 * The cash-ups that ended in the filtered days (the last fortnight at first), newest first, a
 * page at a time; the status filters what came. `loadMore` asks for the next page while there is
 * one.
 */
export const useCoverList = () => {
  useSentBack();

  const [{ created, status }] = useMultiQueryState(CoverFilters);
  const range = parseDateRange(created);
  const today = new Date();
  const from = range?.from ?? startOfDay(subDays(today, DEFAULT_DAYS));
  const to = range?.to ?? endOfDay(today);

  const query = useInfiniteQuery(
    orpc.covers.list.infiniteOptions({
      input: (page: number) => ({ from, to, page, perPage: PER_PAGE }),
      initialPageParam: 1,
      getNextPageParam: (last, pages) => (last.length === PER_PAGE ? pages.length + 1 : undefined),
      placeholderData: (previous) => previous,
    }),
  );

  const covers = (query.data?.pages ?? []).flat();

  return {
    covers: status ? covers.filter((cover) => cover.status === status) : covers,
    loading: query.isPending,
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
  };
};
