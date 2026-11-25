import { useAtomValue } from 'jotai';
import { Hash } from 'lucide-react';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useCartPrices } from '@/hooks/useCartPrices';
import { cartAtom } from '@/store/cart.store';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';

/** The order's number and day, then its total as the hub prices the cart: the screen's focal number. */
export const TotalAmount = () => {
  const { order } = useActiveOrder();
  const { currency } = useConfig();
  const { total } = useCartPrices();
  const cart = useAtomValue(cartAtom);
  const [day, count] = order?.number.split('_') ?? [];
  const units = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="col-span-2 flex items-end justify-between gap-3">
      <div className="min-w-0 text-sm text-muted-foreground">
        {order ? (
          <p className="flex items-center gap-1 font-semibold text-foreground">
            <Hash className="size-3.5" strokeWidth={3} aria-hidden />
            <span className="tabular-nums">{count}</span>
            <span className="font-normal text-muted-foreground tabular-nums">{day}</span>
          </p>
        ) : (
          <p className="font-semibold text-foreground">Шинэ захиалга</p>
        )}
        <p className="tabular-nums">{units ? `${units} бараа` : 'Бараа алга'}</p>
      </div>
      <div className="text-right">
        <p className="text-xs font-semibold text-muted-foreground">Нийт</p>
        <p className="text-3xl font-black leading-none tracking-tight tabular-nums">
          {formatMoney(total, currency)}
        </p>
      </div>
    </div>
  );
};
