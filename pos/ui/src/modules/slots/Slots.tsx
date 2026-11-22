import { useQuery } from '@tanstack/react-query';
import { cva } from 'class-variance-authority';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import { useOpenOrder } from '@/modules/orders/ActiveOrders';
import { cartChangedAtom } from '@/store/cart.store';
import { slotCodeAtom } from '@/store/order.store';
import { selectedTabAtom } from '@/store/ui.store';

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

/** The POS's tables: free, busy with an unpaid order, or the one chosen for the cart. */
export const Slots = () => {
  const { config } = useConfig();
  const [slotCode, setSlotCode] = useAtom(slotCodeAtom);
  const setTab = useSetAtom(selectedTabAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const tab = useAtomValue(selectedTabAtom);
  const { choose, dialog } = useOpenOrder();

  const { data } = useQuery(
    orpc.orders.list.queryOptions({ input: { paid: false, perPage: 200 } }),
  );

  if (!config.slots.length || tab !== 'slots') return null;

  const busy = new Map(
    (data?.orders ?? []).flatMap((order) => (order.slotCode ? [[order.slotCode, order]] : [])),
  );

  return (
    <ScrollArea className="flex-auto">
      <div className="grid grid-cols-4 gap-3 pr-3 md:grid-cols-6">
        {config.slots.map((slot) => {
          const order = busy.get(slot.code);

          return (
            <Button
              key={slot.id}
              variant="ghost"
              className={slotVariants({
                status: slot.code === slotCode ? 'chosen' : order ? 'busy' : 'free',
              })}
              onClick={() => {
                if (order) {
                  choose(order.id);
                } else {
                  setSlotCode(slot.code);
                  setChanged(true);
                }

                setTab('products');
              }}
            >
              {slot.code}
              {slot.name && <small className="font-medium">{slot.name}</small>}
              {order && <small className="font-medium">#{order.number.split('_')[1]}</small>}
            </Button>
          );
        })}
      </div>
      {dialog}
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
