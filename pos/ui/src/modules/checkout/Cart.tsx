import { useAtomValue } from 'jotai';
import { ShoppingBasketIcon } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { type PricedLine, useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { cartAtom } from '@/store/cart.store';
import { CartItem } from './CartItem';

/** The free units pricing plans give the cart, by product: the hub adds them itself. */
const BonusItems = ({ lines }: { lines: PricedLine[] }) => {
  const { currency } = useConfig();
  const bonuses = new Map<string, { name: string; quantity: number }>();

  for (const line of lines) {
    bonuses.set(line.productId, {
      name: line.name,
      quantity: (bonuses.get(line.productId)?.quantity ?? 0) + line.quantity,
    });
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
  const { lineOf, bonuses } = useCartPrices();

  if (!cart.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
        <ShoppingBasketIcon
          className="size-10 text-muted-foreground"
          strokeWidth={1.5}
          aria-hidden
        />
        <p className="font-semibold">Сагс хоосон байна</p>
        <p className="text-sm text-muted-foreground">
          Бараан дээр дарж нэмнэ үү, эсвэл баркодыг уншуулна уу.
        </p>
      </div>
    );
  }

  return (
    <ScrollArea className="flex flex-auto flex-col">
      <AnimatePresence>
        {cart.map((item, index) => (
          <CartItem key={item.key} item={item} line={lineOf(item)} first={index === 0} />
        ))}
      </AnimatePresence>
      <BonusItems lines={bonuses} />
    </ScrollArea>
  );
};
