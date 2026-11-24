import { useQuery } from '@tanstack/react-query';
import { cva } from 'class-variance-authority';
import { useAtom, useAtomValue } from 'jotai';
import { Button, type ButtonProps } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import type { OrderRow, Slot } from '@/lib/types';
import { slotCodeAtom } from '@/store/order.store';
import { selectedTabAtom } from '@/store/ui.store';
import { SlotMenu, useSlotActions } from './SlotMenu';

const slotVariants = cva(
  'relative flex aspect-square h-auto flex-col items-center justify-center rounded-lg border-2 text-base font-black',
  {
    variants: {
      status: {
        free: 'border-green-400 bg-white text-black hover:bg-green-50',
        busy: 'border-amber-400 bg-amber-400 text-black hover:bg-amber-400/90',
        chosen: 'border-primary bg-primary text-white hover:bg-primary/90',
      },
    },
    defaultVariants: { status: 'free' },
  },
);

/** A table's button: its code and name, and its unpaid order's number, or how many it has. */
const SlotButton = ({
  table,
  orders,
  chosen,
  ...props
}: ButtonProps & { table: Slot; orders: OrderRow[]; chosen: boolean }) => (
  <Button
    {...props}
    variant="ghost"
    className={slotVariants({ status: chosen ? 'chosen' : orders.length ? 'busy' : 'free' })}
  >
    {table.code}
    {table.name && <small className="font-medium">{table.name}</small>}
    {orders[0] && (
      <small className="font-medium">
        {orders.length > 1 ? `${orders.length} захиалга` : `#${orders[0].number.split('_')[1]}`}
      </small>
    )}
  </Button>
);

/**
 * The POS's tables: free, busy with unpaid orders, or the one the till's order is on. A free
 * table takes the till's new order at once; one with orders, or any while the till has a saved
 * order open, asks what to do (`SlotMenu`).
 */
export const Slots = () => {
  const { config } = useConfig();
  const slotCode = useAtomValue(slotCodeAtom);
  const tab = useAtomValue(selectedTabAtom);
  const actions = useSlotActions();

  const { data } = useQuery(
    orpc.orders.list.queryOptions({ input: { paid: false, perPage: 200 } }),
  );

  if (!config.slots.length || tab !== 'slots') return null;

  return (
    <ScrollArea className="flex-auto">
      <div className="grid grid-cols-4 gap-3 pr-3 md:grid-cols-6">
        {config.slots.map((slot) => {
          const orders = (data?.orders ?? []).filter((order) => order.slotCode === slot.code);
          const chosen = slot.code === slotCode;

          return orders.length || actions.activeId ? (
            <SlotMenu key={slot.id} table={slot} orders={orders} chosen={chosen} actions={actions}>
              <SlotButton table={slot} orders={orders} chosen={chosen} />
            </SlotMenu>
          ) : (
            <SlotButton
              key={slot.id}
              table={slot}
              orders={orders}
              chosen={chosen}
              onClick={() => actions.seat(slot.code)}
            />
          );
        })}
      </div>
      {actions.dialog}
    </ScrollArea>
  );
};

/** The restaurant layout's switch between the tables and the menu. */
export const SelectTab = () => {
  const [tab, setTab] = useAtom(selectedTabAtom);
  const slotCode = useAtomValue(slotCodeAtom);

  return (
    <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-neutral-100 p-1 shadow-sm">
      <Button
        size="sm"
        className="rounded-full font-bold"
        variant={tab === 'slots' ? 'default' : 'ghost'}
        onClick={() => setTab('slots')}
      >
        Ширээ{slotCode && ` (${slotCode})`}
      </Button>
      <Button
        size="sm"
        className="rounded-full font-bold"
        variant={tab === 'products' ? 'default' : 'ghost'}
        onClick={() => setTab('products')}
      >
        Бүтээгдэхүүн
      </Button>
    </div>
  );
};
