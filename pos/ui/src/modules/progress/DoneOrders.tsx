import { IconArrowBackUp, IconX } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, IconTip, ScrollArea } from 'erxes-ui';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';
import { showError } from './orderChange';

const DoneOrderAction = ({ id, complete }: { id: string; complete?: boolean }) => {
  const queryClient = useQueryClient();
  const Icon = complete ? IconX : IconArrowBackUp;
  const label = complete ? 'Захиалгыг бүрэн дуусгах' : 'Захиалгыг буцаах';

  const change = useMutation(
    orpc.orders.changeStatus.mutationOptions({
      onSuccess: () => refreshOrders(queryClient),
      onError: showError,
    }),
  );

  return (
    <IconTip label={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        disabled={change.isPending}
        onClick={() => change.mutate({ id, status: complete ? 'complete' : 'reDoing' })}
      >
        <Icon aria-hidden />
      </Button>
    </IconTip>
  );
};

const DoneOrder = ({ order }: { order: OrderRow }) => {
  const [day, number] = order.number.split('_');

  return (
    <div className="flex h-8 flex-none items-center rounded-lg border border-success/20 bg-success/10 text-success-text">
      <DoneOrderAction id={order.id} />
      <span className="px-1 text-sm font-medium tabular-nums" title={day}>
        {number}
      </span>
      <DoneOrderAction id={order.id} complete />
    </div>
  );
};

export const DoneOrders = () => {
  const { data } = useQuery(
    orpc.orders.list.queryOptions({
      input: { statuses: ['done'], sortField: 'updatedAt', sortDirection: 'desc', perPage: 50 },
    }),
  );

  return (
    <ScrollArea.Root className="min-w-0 flex-auto">
      <ScrollArea.Viewport>
        <div className="flex h-10 items-center gap-2 pr-2">
          {(data?.orders ?? []).map((order) => (
            <DoneOrder key={order.id} order={order} />
          ))}
        </div>
      </ScrollArea.Viewport>
      <ScrollArea.Bar orientation="horizontal" />
    </ScrollArea.Root>
  );
};
