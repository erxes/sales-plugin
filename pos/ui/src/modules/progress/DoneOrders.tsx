import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownIcon, XIcon } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { onError } from '@/components/ui/use-toast';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';

/** Sends a ready order back to the kitchen, or completes it. */
const DoneOrderAction = ({ id, complete }: { id: string; complete?: boolean }) => {
  const queryClient = useQueryClient();
  const Icon = complete ? XIcon : ArrowDownIcon;
  const label = complete ? 'Захиалгыг бүрэн дуусгах' : 'Захиалгыг буцаах';

  const change = useMutation(
    orpc.orders.changeStatus.mutationOptions({
      onSuccess: () => refreshOrders(queryClient),
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            disabled={change.isPending}
            className="flex h-full w-8 items-center justify-center transition-colors hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50"
            onClick={() => change.mutate({ id, status: complete ? 'complete' : 'reDoing' })}
          >
            <Icon className="size-4" strokeWidth={2.5} aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

/** A ready order's number, between sending it back and completing it. */
const DoneOrder = ({ order }: { order: OrderRow }) => {
  const [day, number] = order.number.split('_');

  return (
    <div className="flex h-9 flex-none items-stretch overflow-hidden rounded-lg bg-success text-success-foreground shadow-xs">
      <DoneOrderAction id={order.id} />
      <span className="flex items-center px-1 text-lg font-black tabular-nums" title={day}>
        {number}
      </span>
      <DoneOrderAction id={order.id} complete />
    </div>
  );
};

/** The kitchen's ready orders across its header, last readied first. */
export const DoneOrders = () => {
  const { data } = useQuery(
    orpc.orders.list.queryOptions({
      input: { statuses: ['done'], sortField: 'updatedAt', sortDirection: 'desc', perPage: 50 },
    }),
  );

  return (
    <ScrollArea orientation="horizontal" className="min-w-0 flex-auto">
      <div className="flex h-12 items-center gap-2 pr-2">
        {(data?.orders ?? []).map((order) => (
          <DoneOrder key={order.id} order={order} />
        ))}
      </div>
    </ScrollArea>
  );
};
