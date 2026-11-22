import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { onError } from '@/components/ui/use-toast';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';

/** Sends a ready order back to the kitchen, or completes it. */
const DoneOrderAction = ({ id, complete }: { id: string; complete?: boolean }) => {
  const queryClient = useQueryClient();
  const Icon = complete ? XIcon : ArrowDownIcon;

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
          <Button
            variant="ghost"
            size="sm"
            className="px-2 hover:bg-green-400 hover:text-white"
            iconOnly
            loading={change.isPending}
            aria-label={complete ? 'Захиалгыг бүрэн дуусгах' : 'Захиалгыг буцаах'}
            onClick={() => change.mutate({ id, status: complete ? 'complete' : 'reDoing' })}
          >
            <Icon className="h-5 w-5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <p>{complete ? 'Захиалгыг бүрэн дуусгах' : 'Захиалгыг буцаах'}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

const DoneOrder = ({ order }: { order: OrderRow }) => (
  <Button className="mx-1 space-x-1 bg-green-500 px-0 hover:bg-green-500" size="sm" Component="div">
    <DoneOrderAction id={order.id} />
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger>
          <span className="font-extrabold">{order.number.split('_')[1]}</span>
        </TooltipTrigger>
        <TooltipContent>
          <p>{order.number}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
    <DoneOrderAction id={order.id} complete />
  </Button>
);

/** The kitchen's ready orders across its header, last readied first. */
export const DoneOrders = () => {
  const { data } = useQuery(
    orpc.orders.list.queryOptions({
      input: { statuses: ['done'], sortField: 'updatedAt', sortDirection: 'desc', perPage: 50 },
    }),
  );

  return (
    <ScrollArea orientation="horizontal">
      <div className="flex items-center py-1">
        {(data?.orders ?? []).map((order) => (
          <DoneOrder key={order.id} order={order} />
        ))}
      </div>
    </ScrollArea>
  );
};
