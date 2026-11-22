import { useMutation } from '@tanstack/react-query';
import { useMutationHandlers, useRemoveHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';

/**
 * What changes a deal, each refetching the board, its totals and the open deal, with its coupon
 * and vouchers, which a win uses and a new customer changes; `onRemoved` runs once a deleted
 * deal's lists are fresh.
 */
export const useDealMutations = (onRemoved?: () => void) => {
  const keys = [orpc.deals.key(), orpc.stages.key(), orpc.coupons.key(), orpc.vouchers.key()];
  const handlers = useMutationHandlers(keys);

  return {
    update: useMutation(orpc.deals.update.mutationOptions(handlers)),
    move: useMutation(orpc.deals.move.mutationOptions(handlers)),
    watch: useMutation(orpc.deals.watch.mutationOptions(handlers)),
    copy: useMutation(orpc.deals.copy.mutationOptions(handlers)),
    archive: useMutation(orpc.deals.archive.mutationOptions(handlers)),
    restore: useMutation(orpc.deals.restore.mutationOptions(handlers)),
    remove: useMutation(orpc.deals.remove.mutationOptions(useRemoveHandlers(keys, onRemoved))),
  };
};
