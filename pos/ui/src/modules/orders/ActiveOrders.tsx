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
import type { OrderRow } from '@/lib/types';
import { configAtom } from '@/store/config.store';
import { cartAtom, cartChangedAtom, activeOrderIdAtom } from '@/store/cart.store';
import { openOrderAtom, setInitialAtom } from '@/store/order.store';

const statusVariants = cva(
  'font-extrabold relative overflow-visible my-2 mx-1 py-2 h-auto text-sm whitespace-nowrap',
  {
    variants: {
      status: {
        pending: 'bg-amber-400 hover:bg-amber-400/90',
        reDoing: 'bg-amber-400 hover:bg-amber-400/90',
        doing: 'bg-amber-400 hover:bg-amber-400/90',
        done: 'bg-green-400 hover:bg-green-400/90',
        complete: 'bg-green-300 hover:bg-green-300/90',
        new: 'bg-zinc-500 hover:bg-zinc-500/90',
        return: 'bg-zinc-500 hover:bg-zinc-500/90',
      },
    },
    defaultVariants: { status: 'new' },
  },
);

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
        <Button className={statusVariants({ status: order.status })} onClick={onChoose}>
          {order.isPre && <AlarmClockIcon className="h-5 w-5 mr-1 -ml-1" strokeWidth={2.2} />}
          {order.number.split('_')[1]}
          {order.slotCode && ` (${order.slotCode})`}
          {active && (
            <span className="absolute -right-2 -top-2 rounded-full border-2 border-white bg-inherit p-1 text-white">
              <CheckIcon className="h-3 w-3" strokeWidth={4} />
            </span>
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>
          {order.number.split('_')[0]} {ORDER_STATUS_LABELS[order.status]}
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
    <div className="flex flex-auto items-center overflow-hidden h-[52px]">
      <Button
        variant="outline"
        className="my-2 mx-1 h-auto flex-none py-2 text-sm font-extrabold whitespace-nowrap"
        disabled={!activeId && !cart.length}
        onClick={() => choose(null)}
      >
        <PlusIcon className="h-4 w-4 mr-1 -ml-1" strokeWidth={3} />
        Шинэ захиалга
      </Button>
      <ScrollArea orientation="horizontal" className="h-full flex-auto">
        <div className="flex items-center">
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
