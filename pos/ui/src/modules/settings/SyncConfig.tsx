import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import type { ButtonProps } from '@/components/ui/button';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { currentPosIdAtom } from '@/store/config.store';
import { SettingsButton } from './components/Button';

/** Pulls the POS's config (settings, menu, tables, cashiers) from erxes again. */
export const SyncConfig = (props: ButtonProps) => {
  const posId = useAtomValue(currentPosIdAtom);
  const queryClient = useQueryClient();

  const sync = useMutation(
    orpc.configs.sync.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'config has been synced successfully.' });
        await queryClient.invalidateQueries({ queryKey: orpc.configs.key() });
      },
      onError: (error) => onError(error.message),
    }),
  );

  return (
    <SettingsButton
      {...props}
      onClick={() => posId && sync.mutate({ posId })}
      loading={sync.isPending}
    />
  );
};
