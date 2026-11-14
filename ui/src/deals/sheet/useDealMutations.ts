import { useMutation } from '@tanstack/react-query';
import { useMutationHandlers } from '../../lib/mutations.ts';
import { orpc } from '../../orpc.ts';

/** What changes a deal, each refetching the board, its totals and the open deal. */
export const useDealMutations = (onRemoved?: () => void) => {
  const keys = [orpc.deals.key(), orpc.stages.key()];
  const handlers = useMutationHandlers(keys);

  return {
    update: useMutation(orpc.deals.update.mutationOptions(handlers)),
    move: useMutation(orpc.deals.move.mutationOptions(handlers)),
    watch: useMutation(orpc.deals.watch.mutationOptions(handlers)),
    copy: useMutation(orpc.deals.copy.mutationOptions(handlers)),
    archive: useMutation(orpc.deals.archive.mutationOptions(handlers)),
    restore: useMutation(orpc.deals.restore.mutationOptions(handlers)),
    remove: useMutation(orpc.deals.remove.mutationOptions(useMutationHandlers(keys, onRemoved))),
  };
};
