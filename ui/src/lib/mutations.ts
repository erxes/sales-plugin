import { type QueryKey, useQueryClient } from '@tanstack/react-query';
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
