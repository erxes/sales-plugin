import { useSetAtom } from 'jotai';
import type { z } from 'zod';
import { useQueryState } from '@/hooks/useQueryState';
import { filterPageState } from './filterStates';
import { useFilterContext } from './FilterProvider';

/** A filter's URL value; setting it sends the filtered list back to its first page. */
export const useFilterQueryState = <T>(queryKey: string, schema: z.ZodType<T>) => {
  const { sessionKey } = useFilterContext();
  const [value, setValue] = useQueryState(queryKey, schema);
  const setPage = useSetAtom(filterPageState(sessionKey ?? ''));

  const setFilter = (next: T | null) => {
    setValue(next);

    if (sessionKey) setPage(1);
  };

  return [value, setFilter] as const;
};
