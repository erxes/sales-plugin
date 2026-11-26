import { useMutation } from '@tanstack/react-query';
import { cva } from 'class-variance-authority';
import { useAtomValue } from 'jotai';
import { AlarmClockIcon, CheckIcon, ChevronsUpDownIcon, SoupIcon, TruckIcon } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { onError } from '@/components/ui/use-toast';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import { orpc } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { showItemsAtom } from '@/store/progress.store';
import { ActiveOrderItem, useAfterChange } from './ActiveOrderItem';
import { TimerBadge } from './TimerBadge';

/** Where the order is in the kitchen: new grey, being made or waiting amber. */
const statusDot = cva('size-2 flex-none rounded-full', {
  variants: {
    status: {
      new: 'bg-zinc-400',
      doing: 'bg-amber-500',
      reDoing: 'bg-amber-500',
      pending: 'bg-amber-500',
      done: 'bg-success',
      complete: 'bg-success',
      return: 'bg-zinc-400',
    },
  },
  defaultVariants: { status: 'new' },
});

const DeliveryNote = z.object({ description: z.string() });

/** The order's note, or its delivery's; a long one is cut to 30 letters with the rest on hover. */
const Description = ({ order }: { order: Order }) => {
  const delivery = DeliveryNote.safeParse(order.deliveryInfo);
  const description = order.description || (delivery.success ? delivery.data.description : '');

  if (description.length < 30)
    return <p className="min-w-0 text-sm text-muted-foreground">{description}</p>;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger className="min-w-0 truncate text-left text-sm text-muted-foreground">
          {`${description.slice(0, 30)}...`}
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
      className="h-10 flex-none gap-1.5 bg-success px-4 font-semibold text-success-foreground hover:bg-success/90"
      loading={change.isPending}
      onClick={() => change.mutate({ id, status: 'done' })}
    >
      {!change.isPending && <CheckIcon className="size-5" strokeWidth={2.5} aria-hidden />}
      Бэлэн болсон
    </Button>
  );
};

/** The order's number, large enough to read across the kitchen, its type, table and timers. */
const ActiveOrderHeader = ({ order }: { order: Order }) => {
  const [day, number] = order.number.split('_');
  const TypeIcon = order.type === 'eat' ? SoupIcon : TruckIcon;

  return (
    <div className="flex items-start gap-3 p-4 pb-3">
      <div className="min-w-0 flex-auto">
        <div className="flex items-baseline gap-2">
          <span className="text-4xl leading-none font-black tabular-nums">{number}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{day}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-medium">
          <span className="inline-flex items-center gap-1.5">
            <TypeIcon className="size-4 text-muted-foreground" aria-hidden />
            {ORDER_TYPE_LABELS[order.type]}
          </span>
          {order.slotCode && <span className="text-muted-foreground">{order.slotCode}</span>}
          {order.isPre && (
            <span className="inline-flex items-center gap-1 text-amber-600">
              <AlarmClockIcon className="size-4" aria-hidden />
              Урьдчилсан
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-none flex-col items-end gap-1.5">
        <TimerBadge date={order.dueAt ?? order.updatedAt} isDueDate={Boolean(order.dueAt)} />
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium">
          <span className={statusDot({ status: order.status })} aria-hidden />
          {ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>
    </div>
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
  const showItems = useAtomValue(showItemsAtom);
  const ready = () => onReady(order.id);
  const items = order.items.filter((item) => !item.isPackage);

  return (
    // Each change of the setting opens or closes every order anew.
    <Collapsible key={String(showItems)} defaultOpen={showItems}>
      <article className="overflow-hidden rounded-lg bg-background shadow-xs">
        <ActiveOrderHeader order={order} />
        <CollapsibleContent>
          <div className="mx-2 space-y-0.5 border-t border-dashed py-1">
            {items.map((item) => (
              <ActiveOrderItem key={item.id} item={item} onReady={ready} />
            ))}
          </div>
        </CollapsibleContent>
        <footer className="flex items-center gap-2 border-t px-4 py-3">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              className="-ml-2 h-10 flex-none gap-1.5 px-2 text-[13px] font-medium"
            >
              <ChevronsUpDownIcon className="size-4" aria-hidden />
              {items.length} бараа
            </Button>
          </CollapsibleTrigger>
          <div className="min-w-0 flex-auto">
            <Description order={order} />
          </div>
          <ChangeOrderStatus id={order.id} onReady={ready} />
        </footer>
      </article>
    </Collapsible>
  );
};
