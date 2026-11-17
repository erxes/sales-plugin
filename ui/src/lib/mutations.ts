import { matchQuery, type QueryKey, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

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

/** A record's `get` procedure, whose query key names the record. */
interface RecordQuery {
  queryKey: (options: { input: { id: string } }) => QueryKey;
}

/**
 * `useMutationHandlers` for a delete: `keys` refetch except the deleted record's own query
 * (`get`), which would only answer 404 while its page or panel is still open; then `onDone`
 * leaves it.
 */
export const useRemoveHandlers = (keys: QueryKey[], get: RecordQuery, onDone?: () => void) => {
  const queryClient = useQueryClient();
  const { t } = useTranslation('sales');

  return {
    onSuccess: async (_removed: unknown, { id }: { id: string }) => {
      const gone = get.queryKey({ input: { id } });

      await Promise.all(
        keys.map((queryKey) =>
          queryClient.invalidateQueries({
            queryKey,
            predicate: (query) => !matchQuery({ queryKey: gone }, query),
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
