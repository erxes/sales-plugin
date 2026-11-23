import { Hash } from 'lucide-react';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';

/** The order's number and total, as the hub prices the cart. */
export const TotalAmount = () => {
  const { order } = useActiveOrder();
  const { currency } = useConfig();
  const { total } = useCartPrices();
  const [day, count] = order?.number.split('_') ?? [];

  return (
    <div className="col-span-2 flex items-center justify-between text-base font-extrabold leading-none">
      <div className="flex items-baseline gap-0.5 mr-2">
        {order && <Hash className="h-3 w-3" strokeWidth={3} />}
        <div className="font-black leading-none">{count}</div>
        <small className="font-normal text-xs leading-none">{day}</small>
      </div>
      <div>{formatMoney(total, currency)}</div>
    </div>
  );
};
