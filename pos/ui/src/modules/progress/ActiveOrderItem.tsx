import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, SoupIcon, TruckIcon } from 'lucide-react';
import { LoaderIcon } from '@/components/ui/loader';
import { onError } from '@/components/ui/use-toast';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order, OrderItem } from '@/lib/types';
import { cn } from '@/lib/utils';

/** What follows a change: the lists refreshed, and the kitchen ticket once the order is ready. */
export const useAfterChange = (onReady: () => void) => {
  const queryClient = useQueryClient();

  return async (order: Order) => {
    if (order.status === 'done') onReady();

    await refreshOrders(queryClient);
  };
};

/**
 * A line to make: a tap marks it made, or back to making. The order turns ready once every line
 * is made.
 */
export const ActiveOrderItem = ({ item, onReady }: { item: OrderItem; onReady: () => void }) => {
  const change = useMutation(
    orpc.orders.changeItemStatus.mutationOptions({
      onSuccess: useAfterChange(onReady),
      onError: ({ message }) => onError(message),
    }),
  );

  const Icon = item.isTake ? TruckIcon : SoupIcon;
  const isDone = item.status === 'done';

  return (
    <button
      type="button"
      aria-pressed={isDone}
      disabled={change.isPending}
      className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 aria-pressed:bg-muted"
      onClick={() => change.mutate({ id: item.id, status: isDone ? 'confirm' : 'done' })}
    >
      <span
        className={cn(
          'mt-0.5 flex size-5 flex-none items-center justify-center rounded border',
          isDone ? 'border-success bg-success text-success-foreground' : 'border-input',
        )}
        aria-hidden
      >
        {change.isPending ? (
          <LoaderIcon className="mr-0 size-3.5" />
        ) : (
          isDone && <CheckIcon className="size-3.5" strokeWidth={3} />
        )}
      </span>
      <span className="min-w-0 flex-auto">
        <span
          className={cn(
            'flex items-center gap-1.5 text-base font-medium',
            isDone && 'text-muted-foreground line-through',
          )}
        >
          <Icon
            className="size-4 flex-none text-muted-foreground"
            aria-label={item.isTake ? 'Авч явах' : 'Зааланд'}
          />
          <span className="min-w-0 break-words">{item.name}</span>
        </span>
        {item.description && (
          <span className="mt-1 block text-sm text-muted-foreground">{item.description}</span>
        )}
      </span>
      <span className="flex-none text-lg font-bold tabular-nums">×{item.quantity}</span>
    </button>
  );
};
