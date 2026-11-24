import { useAtomValue, useSetAtom } from 'jotai';
import { ArrowRightLeftIcon, CheckIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import type { OrderRow, Slot } from '@/lib/types';
import { useOpenOrder } from '@/modules/orders/ActiveOrders';
import { activeOrderIdAtom, cartChangedAtom } from '@/store/cart.store';
import { slotCodeAtom } from '@/store/order.store';
import { selectedTabAtom } from '@/store/ui.store';

/** What a table does with the till's order: takes it, opens one of its own, or starts a new one. */
export const useSlotActions = () => {
  const activeId = useAtomValue(activeOrderIdAtom);
  const setSlotCode = useSetAtom(slotCodeAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const setTab = useSetAtom(selectedTabAtom);
  const { order } = useActiveOrder();
  const { choose, dialog } = useOpenOrder();
  const toProducts = () => setTab('products');

  /** The till's order, new or open, goes on the table. */
  const seat = (code: string) => {
    setSlotCode(code);
    setChanged(true);
    toProducts();
  };

  return {
    activeId,
    /** The number of the order the till has open, without its day. */
    openNumber: order?.number.split('_')[1],
    dialog,
    seat,
    /** Opens one of the table's orders; the one already open just shows its products. */
    open: (id: string) => (id === activeId ? toProducts() : choose(id, toProducts)),
    /** A new order on the table: the till's new order takes it, an open one is left first. */
    start: (code: string) => (activeId ? choose(null, () => seat(code)) : seat(code)),
  };
};

/**
 * A table's menu, as the old till's was: its unpaid orders to open, the till's open order to move
 * onto it, and a new order on it.
 */
export const SlotMenu = ({
  table,
  orders,
  chosen,
  actions,
  children,
}: {
  table: Slot;
  orders: OrderRow[];
  /** The till's order is on this table. */
  chosen: boolean;
  actions: ReturnType<typeof useSlotActions>;
  /** The table's button. */
  children: ReactNode;
}) => {
  const { currency } = useConfig();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuLabel className="text-sm">
          {table.code}
          {table.name && ` · ${table.name}`}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {orders.map((order) => (
          <DropdownMenuItem
            key={order.id}
            className="gap-2 py-2 text-sm"
            onSelect={() => actions.open(order.id)}
          >
            <span className="font-bold">#{order.number.split('_')[1]}</span>
            <span className="text-stone-500">{ORDER_STATUS_LABELS[order.status]}</span>
            <span className="ml-auto font-semibold">
              {formatMoney(order.totalAmount, currency)}
            </span>
            {order.id === actions.activeId && <CheckIcon className="h-4 w-4" strokeWidth={3} />}
          </DropdownMenuItem>
        ))}
        {orders.length > 0 && <DropdownMenuSeparator />}
        {actions.activeId && !chosen && (
          <DropdownMenuItem
            className="gap-2 py-2 text-sm"
            onSelect={() => actions.seat(table.code)}
          >
            <ArrowRightLeftIcon className="h-4 w-4" />
            {actions.openNumber ?? 'Нээлттэй'} захиалгыг энд шилжүүлэх
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="gap-2 py-2 text-sm" onSelect={() => actions.start(table.code)}>
          <PlusIcon className="h-4 w-4" strokeWidth={3} />
          Шинэ захиалга
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
