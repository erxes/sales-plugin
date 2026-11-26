import { useMutation, useQueryClient } from '@tanstack/react-query';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { SettingsButton } from './components/Button';

/** Fetches the menu's stock from Erkhet again. */
export const FetchRemainders = () => {
  const queryClient = useQueryClient();

  const refetch = useMutation(
    orpc.remainders.refetch.mutationOptions({
      onSuccess: async ({ count }) => {
        toast({ variant: 'success', description: `${count} барааны үлдэгдэл татлаа` });
        await queryClient.invalidateQueries({ queryKey: orpc.remainders.key() });
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <SettingsButton loading={refetch.isPending} onClick={() => refetch.mutate({})}>
      Үлдэгдэл татах
    </SettingsButton>
  );
};
