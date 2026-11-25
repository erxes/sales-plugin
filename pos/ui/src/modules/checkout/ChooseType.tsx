import { useAtom, useSetAtom } from 'jotai';
import { ORDER_TYPE_LABELS } from '@/lib/constants';
import type { OrderType } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useConfig } from '@/hooks/useConfig';
import { cartChangedAtom } from '@/store/cart.store';
import { orderTypeAtom } from '@/store/order.store';

/** Eat in, take away, delivery or a stock-out type, as the POS allows: one tap each. */
export const ChooseType = () => {
  const { config } = useConfig();
  const [type, setType] = useAtom(orderTypeAtom);
  const setChanged = useSetAtom(cartChangedAtom);

  const types = config.pos.allowTypes.length
    ? config.pos.allowTypes
    : (['eat', 'take'] satisfies OrderType[]);

  return (
    <div
      role="radiogroup"
      aria-label="Захиалгын төрөл"
      className="col-span-2 flex gap-1 overflow-x-auto rounded-lg bg-muted p-1 scrollbar-hide"
    >
      {types.map((one) => (
        <button
          type="button"
          role="radio"
          aria-checked={one === type}
          key={one}
          className={cn(
            'h-10 min-w-20 flex-1 rounded-md px-3 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            one === type
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
          onClick={() => {
            setType(one);
            setChanged(true);
          }}
        >
          {ORDER_TYPE_LABELS[one]}
        </button>
      ))}
    </div>
  );
};
