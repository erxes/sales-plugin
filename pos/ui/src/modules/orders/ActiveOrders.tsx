import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cva } from 'class-variance-authority';
import { useAtomValue, useSetAtom } from 'jotai';
import { AlarmClockIcon, CheckIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { onError } from '@/components/ui/use-toast';
import { ORDER_STATUS_LABELS } from '@/lib/constants';
import { orpc } from '@/lib/orpc';
import { cn } from '@/lib/utils';
import type { OrderRow } from '@/lib/types';
import { configAtom } from '@/store/config.store';
import { cartAtom, cartChangedAtom, activeOrderIdAtom } from '@/store/cart.store';
import { openOrderAtom, setInitialAtom } from '@/store/order.store';

/** The kitchen's progress as a dot: waiting or cooking amber, ready green, new or returned grey. */
const statusDot = cva('size-2 flex-none rounded-full', {
  variants: {
    status: {
      pending: 'bg-amber-500',
      reDoing: 'bg-amber-500',
      doing: 'bg-amber-500',
      done: 'bg-success',
      complete: 'bg-success',
      new: 'bg-zinc-400',
      return: 'bg-zinc-400',
    },
  },
  defaultVariants: { status: 'new' },
});

const ChooseOrder = ({
  order,
  active,
  onChoose,
}: {
  order: OrderRow;
  active: boolean;
  onChoose: () => void;
}) => (
  <TooltipProvider>
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-pressed={active}
          onClick={onChoose}
          className={cn(
            'flex h-10 flex-none items-center gap-2 rounded-lg border px-3 text-sm font-bold tabular-nums whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1',
            active
              ? 'border-primary bg-primary text-primary-foreground'
              : 'bg-background text-foreground hover:bg-muted',
          )}
        >
          {active ? (
            <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden />
          ) : (
            <span className={statusDot({ status: order.status })} aria-hidden />
          )}
          {order.isPre && (
            <AlarmClockIcon className="size-4" strokeWidth={2.2} aria-label="Урьдчилсан" />
          )}
          {order.number.split('_')[1]}
          {order.slotCode && (
            <span className={cn('font-medium', active ? 'opacity-80' : 'text-muted-foreground')}>
              {order.slotCode}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <p>
          {order.number.split('_')[0]} · {ORDER_STATUS_LABELS[order.status]}
        </p>
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

/**
 * Opens a saved order in the till, or clears the till for a new one (`null`), then runs the
 * call's `after`, else `onOpened`; asks first when the cart has changes not yet saved.
 */
export const useOpenOrder = (onOpened?: () => void) => {
  const queryClient = useQueryClient();
  const changed = useAtomValue(cartChangedAtom);
  const config = useAtomValue(configAtom);
  const openOrder = useSetAtom(openOrderAtom);
  const setInitial = useSetAtom(setInitialAtom);
  const [asking, setAsking] = useState<{ id: string | null; after?: () => void } | null>(null);

  const open = async (id: string | null, after = onOpened) => {
    try {
      if (id)
        openOrder(await queryClient.query(orpc.orders.detail.queryOptions({ input: { id } })));
      else setInitial(config?.pos.allowTypes[0]);

      after?.();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const choose = (id: string | null, after?: () => void) =>
    changed ? setAsking({ id, after }) : void open(id, after);

  const dialog = (
    <AlertDialog open={Boolean(asking)} onOpenChange={() => setAsking(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Захиалга солих уу?</AlertDialogTitle>
          <AlertDialogDescription>
            {asking?.id
              ? 'Сагсанд хадгалаагүй өөрчлөлт байна. Орхиод өөр захиалга нээх үү?'
              : 'Сагсанд хадгалаагүй өөрчлөлт байна. Орхиод шинэ захиалга эхлэх үү?'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Болих</AlertDialogCancel>
          <AlertDialogAction onClick={() => asking && void open(asking.id, asking.after)}>
            {asking?.id ? 'Нээх' : 'Эхлэх'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { choose, dialog };
};

/**
 * The POS's unpaid orders across the header, for the cashier to open, after the button that
 * clears the till for a new order (off while the till already holds a new, empty one).
 */
export const ActiveOrders = () => {
  const activeId = useAtomValue(activeOrderIdAtom);
  const cart = useAtomValue(cartAtom);
  const { choose, dialog } = useOpenOrder();

  const { data } = useQuery(
    orpc.orders.list.queryOptions({ input: { paid: false, perPage: 100 } }),
  );

  return (
    <div className="flex h-14 min-w-0 flex-auto items-center gap-2 overflow-hidden">
      <Button
        variant="outline"
        className="h-10 flex-none gap-1 border-dashed px-3 font-bold whitespace-nowrap"
        disabled={!activeId && !cart.length}
        onClick={() => choose(null)}
      >
        <PlusIcon className="size-4" strokeWidth={3} aria-hidden />
        Шинэ захиалга
      </Button>
      <ScrollArea orientation="horizontal" className="h-full min-w-0 flex-auto">
        <div className="flex h-14 items-center gap-2 pr-2">
          {(data?.orders ?? []).map((order) => (
            <ChooseOrder
              key={order.id}
              order={order}
              active={order.id === activeId}
              onChoose={() => choose(order.id)}
            />
          ))}
        </div>
      </ScrollArea>
      {dialog}
    </div>
  );
};
