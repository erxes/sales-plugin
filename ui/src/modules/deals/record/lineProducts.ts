import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useDebounce } from 'use-debounce';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';

/** How long typing pauses before the search goes out. */
const SEARCH_WAIT = 300;

const inputOf = (dealId: string, search: string, categoryId?: string | null) => ({
  dealId,
  ...(search.trim() ? { search: search.trim() } : {}),
  ...(categoryId ? { categoryId } : {}),
});

/** The first page of the products the deal's lines can take that `search` finds. */
export const useLineProductSearch = (dealId: string, search: string) => {
  const [settled] = useDebounce(search, SEARCH_WAIT);

  return useQuery({
    ...orpc.dealLines.products.queryOptions({ input: inputOf(dealId, settled) }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
};

/** Those products page after page, in a category or any, for the chooser. */
export const useLineProductPages = (dealId: string, search: string, categoryId: string | null) => {
  const [settled] = useDebounce(search, SEARCH_WAIT);

  return useInfiniteQuery({
    ...orpc.dealLines.products.infiniteOptions({
      input: (cursor) => ({ ...inputOf(dealId, settled, categoryId), cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
};
