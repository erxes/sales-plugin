import { useAtomValue } from 'jotai';
import { AnimatePresence } from 'motion/react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { cartAtom } from '@/store/cart.store';
import { CartItem } from './CartItem';

/** The free units pricing plans gave at the last save, by product: the hub adds them itself. */
const BonusItems = () => {
  const { order } = useActiveOrder();
  const { currency } = useConfig();
  const bonuses = new Map<string, { name: string; quantity: number }>();

  for (const item of order?.items ?? []) {
    if (item.isBonus) {
      bonuses.set(item.productId, {
        name: item.name,
        quantity: (bonuses.get(item.productId)?.quantity ?? 0) + item.quantity,
      });
    }
  }

  if (!bonuses.size) return null;

  return (
    <div className="border-t border-dashed px-4 py-2">
      {[...bonuses].map(([productId, { name, quantity }]) => (
        <div key={productId} className="flex items-center justify-between py-1 text-sm">
          <span className="flex items-center gap-2 overflow-hidden">
            <span className="shrink-0 rounded bg-green-100 px-1 text-[10px] font-semibold text-green-700">
              Бонус
            </span>
            <small className="truncate">{name}</small>
          </span>
          <small className="shrink-0 pl-2 font-semibold">
            {quantity} × {formatMoney(0, currency)}
          </small>
        </div>
      ))}
    </div>
  );
};

export const Cart = () => {
  const cart = useAtomValue(cartAtom);

  if (!cart.length) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Сагс хоосон байна</p>
      </div>
    );
  }

  return (
    <ScrollArea className="flex flex-auto flex-col border-t">
      <AnimatePresence>
        {cart.map((item, index) => (
          <CartItem key={item.key} item={item} first={index === 0} />
        ))}
      </AnimatePresence>
      <BonusItems />
    </ScrollArea>
  );
};
