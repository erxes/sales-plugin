import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { CheckIcon, ChevronsUpDownIcon, SoupIcon, TruckIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoaderIcon } from '@/components/ui/loader';
import { Toggle } from '@/components/ui/toggle';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { onError } from '@/components/ui/use-toast';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order, OrderItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { columnNumberAtom, showItemsAtom } from '@/store/progress.store';
import { TimerBadge } from './TimerBadge';

/** What follows a change: the lists refreshed, and the kitchen ticket once the order is ready. */
const useAfterChange = (onReady: () => void) => {
  const queryClient = useQueryClient();

  return async (order: Order) => {
    if (order.status === 'done') onReady();

    await refreshOrders(queryClient);
  };
};

const ActiveOrderItem = ({ item, onReady }: { item: OrderItem; onReady: () => void }) => {
  const change = useMutation(
    orpc.orders.changeItemStatus.mutationOptions({
      onSuccess: useAfterChange(onReady),
      onError: ({ message }) => onError(message),
    }),
  );

  const Icon = item.isTake ? TruckIcon : SoupIcon;
  const isDone = item.status === 'done';

  return (
    <div className="rounded hover:bg-slate-100">
      <Toggle
        disabled={change.isPending}
        pressed={isDone}
        className="peer h-auto w-full flex-col items-start py-2"
        onPressedChange={() => change.mutate({ id: item.id, status: isDone ? 'confirm' : 'done' })}
      >
        <div className="flex w-full justify-between">
          <span className={cn('inline-flex items-end text-xs', isDone && 'line-through')}>
            {change.isPending ? <LoaderIcon /> : <Icon className="mr-1 h-5 w-5" />}
            {item.name}
          </span>
          <b>x{item.quantity}</b>
        </div>
      </Toggle>
      {item.description && (
        <div className="w-full space-y-2 p-3 text-left text-xs peer-hover:bg-slate-100">
          <Label htmlFor={`description-${item.id}`}>Тайлбар</Label>
          <Input id={`description-${item.id}`} value={item.description} disabled />
        </div>
      )}
    </div>
  );
};

/** The order's note; a long one is cut to 30 letters with the rest on hover. */
const Description = ({ description }: { description: string }) => {
  if (description.length < 30) return <p>{description}</p>;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger>
          <p>{`${description.slice(0, 30)}...`}</p>
        </TooltipTrigger>
        <TooltipContent>
          <p className="max-w-md">{description}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

const ChangeOrderStatus = ({ id, onReady }: { id: string; onReady: () => void }) => {
  const change = useMutation(
    orpc.orders.changeStatus.mutationOptions({
      onSuccess: useAfterChange(onReady),
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <Button
      className="font-medium"
      size="sm"
      variant="secondary"
      loading={change.isPending}
      onClick={() => change.mutate({ id, status: 'done' })}
    >
      {!change.isPending && <CheckIcon className="mr-1 h-5 w-5" strokeWidth={1.5} />}
      Бэлэн болсон
    </Button>
  );
};

/**
 * An order to make: its number, time and status, its lines to tick off, and Бэлэн болсон.
 * `onReady` runs when it is ready, for its kitchen ticket to print.
 */
export const ActiveOrder = ({
  order,
  onReady,
}: {
  order: Order;
  onReady: (id: string) => void;
}) => {
  const columns = useAtomValue(columnNumberAtom);
  const showItems = useAtomValue(showItemsAtom);
  const [day, number] = order.number.split('_');
  const TypeIcon = order.type === 'eat' ? SoupIcon : TruckIcon;
  const ready = () => onReady(order.id);
  const description = order.description ?? '';

  return (
    // Each change of the setting opens or closes every order anew.
    <Collapsible key={String(showItems)} defaultOpen={showItems}>
      <Card>
        <CardHeader
          className={cn(
            'flex-row gap-1 space-y-0 pb-2',
            columns === 3 ? 'items-start' : 'items-center',
          )}
        >
          <CardTitle className="flex flex-auto flex-row flex-wrap items-center justify-between gap-1">
            <div className="inline-flex items-center">
              <TypeIcon className="mr-1 h-5 w-5" />
              <span>
                <span className="text-base">{number}</span>{' '}
                <small className="font-normal text-slate-600">{day}</small>
              </span>
            </div>
            <div className="inline-flex items-center space-x-1">
              <TimerBadge date={order.dueAt ?? order.updatedAt} isDueDate={Boolean(order.dueAt)} />
              <Badge>{order.status}</Badge>
            </div>
          </CardTitle>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-mr-1 h-8 px-2" aria-label="Бараа">
              <ChevronsUpDownIcon className="h-4 w-4" />
            </Button>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="pb-2">
            <div className="space-y-0.5 border-y border-dashed py-1">
              {order.items
                .filter((item) => !item.isPackage)
                .map((item) => (
                  <ActiveOrderItem key={item.id} item={item} onReady={ready} />
                ))}
            </div>
          </CardContent>
        </CollapsibleContent>
        <CardFooter className="justify-between gap-2">
          <Description description={description} />
          <ChangeOrderStatus id={order.id} onReady={ready} />
        </CardFooter>
      </Card>
    </Collapsible>
  );
};
