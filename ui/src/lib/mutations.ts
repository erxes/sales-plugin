import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

/**
 * `onSuccess` refetches `keys`; `onError` shows the API's message (a missing
 * permission, a conflict) in a toast.
 */
export const useMutationHandlers = (keys: QueryKey[], onDone?: () => void) => {
  const queryClient = useQueryClient();
  const { t } = useTranslation('sales');

  return {
    onSuccess: async () => {
      await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      onDone?.();
    },
    onError: (error: Error) => {
      toast({
        variant: 'destructive',
        title: t('save-failed', 'Could not save'),
        description: error.message,
      });
    },
  };
};

/**
 * An oRPC query key's options, when its input names a record by id; a key may run on past them,
 * as a deal's contacts do under its `get`.
 */
const RecordKey = z
  .tuple([z.unknown(), z.object({ input: z.object({ id: z.string() }) })])
  .rest(z.unknown());

/** Whether a query asks about the record `id` (its `get`, its history, …). */
const asksAbout = (queryKey: QueryKey, id: string) =>
  RecordKey.safeParse(queryKey).data?.[1].input.id === id;

/**
 * `useMutationHandlers` for a delete: `keys` refetch except the deleted record's own queries
 * (`get` and any other whose input is its id), which would only answer 404 while its page or
 * panel is still open; then `onDone` leaves it.
 */
export const useRemoveHandlers = (keys: QueryKey[], onDone?: () => void) => {
  const queryClient = useQueryClient();
  const { t } = useTranslation('sales');

  return {
    onSuccess: async (_removed: unknown, { id }: { id: string }) => {
      await Promise.all(
        keys.map((queryKey) =>
          queryClient.invalidateQueries({
            queryKey,
            predicate: (query) => !asksAbout(query.queryKey, id),
          }),
        ),
      );
      onDone?.();
    },
    onError: (error: Error) => {
      toast({
        variant: 'destructive',
        title: t('remove-failed', 'Could not delete'),
        description: error.message,
      });
    },
  };
};
