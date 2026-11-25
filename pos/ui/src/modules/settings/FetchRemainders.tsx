import { useMutation, useQueryClient } from '@tanstack/react-query';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { SettingsButton } from './components/Button';

/** Fetches the menu's stock again: the online store's at the POS's branch, or Erkhet's. */
export const FetchRemainders = () => {
  const queryClient = useQueryClient();

  const refetch = useMutation(
    orpc.remainders.refetch.mutationOptions({
      onSuccess: async ({ count }) => {
        toast({ description: `${count} барааны үлдэгдэл татлаа` });
        await queryClient.invalidateQueries({ queryKey: orpc.remainders.key() });
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <SettingsButton loading={refetch.isPending} onClick={() => refetch.mutate({})}>
      Fetch remainders
    </SettingsButton>
  );
};
