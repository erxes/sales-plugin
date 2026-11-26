import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { Button, type ButtonProps } from '@/components/ui/button';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { currentPosIdAtom } from '@/store/config.store';

/**
 * Pulls the POS's config (settings, menu, tables, cashiers) from erxes again; a button the
 * settings page and the login screen each style.
 */
export const SyncConfig = (props: ButtonProps) => {
  const posId = useAtomValue(currentPosIdAtom);
  const queryClient = useQueryClient();

  const sync = useMutation(
    orpc.configs.sync.mutationOptions({
      onSuccess: async () => {
        toast({ variant: 'success', description: 'Кассын тохиргоо, бараа, ширээг шинэчиллээ' });
        await queryClient.invalidateQueries({ queryKey: orpc.configs.key() });
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <Button
      {...props}
      disabled={!posId}
      loading={sync.isPending}
      onClick={() => posId && sync.mutate({ posId })}
    />
  );
};
