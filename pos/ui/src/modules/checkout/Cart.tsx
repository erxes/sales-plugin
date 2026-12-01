import { IconShoppingBag } from '@tabler/icons-react';
import { Badge, cn, Empty, ScrollArea } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { AnimatePresence } from 'motion/react';
import { type PricedLine, useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { cartAtom } from '@/store/cart.store';
import { CART_COLUMNS, CartItem } from './CartItem';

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
        <div key={productId} className="flex items-center justify-between gap-2 py-1 text-sm">
          <span className="flex min-w-0 items-center gap-2">
            <Badge variant="success" size="sm">
              Бонус
            </Badge>
            <span className="truncate">{name}</span>
          </span>
          <span className="flex-none font-semibold tabular-nums">
            {quantity} × {formatMoney(0, currency)}
          </span>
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
      <Empty size="sm">
        <Empty.Header>
          <Empty.Media variant="icon">
            <IconShoppingBag aria-hidden="true" />
          </Empty.Media>
          <Empty.Title>Сагс хоосон</Empty.Title>
          <Empty.Description>Бараа дээр дарж захиалгад нэмнэ үү.</Empty.Description>
        </Empty.Header>
      </Empty>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className={cn(
          CART_COLUMNS.row,
          'shrink-0 border-b py-1.5 text-xs font-medium text-muted-foreground',
        )}
      >
        <span className="min-w-0 flex-1">Бараа</span>
        <span className={cn(CART_COLUMNS.count, 'text-center')}>Тоо</span>
        <span className={CART_COLUMNS.total}>Дүн</span>
        <span className={CART_COLUMNS.more} />
      </div>
      <ScrollArea className="min-h-0 flex-1" fitWidth>
        <div className="divide-y border-b">
          <AnimatePresence>
            {cart.map((item, index) => (
              <CartItem key={item.key} item={item} line={lineOf(item)} first={index === 0} />
            ))}
          </AnimatePresence>
        </div>
        <BonusItems lines={bonuses} />
      </ScrollArea>
    </div>
  );
};
