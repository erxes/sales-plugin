import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { orpc } from '@/lib/orpc';
import type { OrderItem } from '@/lib/types';
import { cartAtom, cartChangedAtom, cartTotalAtom } from '@/store/cart.store';
import { pulledAtAtom } from '@/store/config.store';
import { useActiveOrder } from './useActiveOrder';
import { useSettledOrderInput } from './useOrderInput';

/** A line as the hub priced it. */
export type PricedLine = Pick<
  OrderItem,
  | 'productId'
  | 'name'
  | 'unitPrice'
  | 'quantity'
  | 'isPackage'
  | 'isBonus'
  | 'discountPercent'
  | 'discount'
  | 'discounts'
> & { id?: string | undefined };

/**
 * The cart as the hub prices it: the open order while the cart is as saved, else a preview of
 * saving it, asked once the cart settles. Until a preview comes the total is the cart's at list
 * prices. `lineOf` finds a cart line's priced line.
 */
export const useCartPrices = () => {
  const cart = useAtomValue(cartAtom);
  const changed = useAtomValue(cartChangedAtom);
  const listTotal = useAtomValue(cartTotalAtom);
  const { order } = useActiveOrder();
  const input = useSettledOrderInput();
  const saved = order && !changed ? order : null;
  const pulledAt = useAtomValue(pulledAtAtom);

  const { data: preview } = useQuery({
    ...orpc.orders.preview.queryOptions({
      input,
      // The hub prices it at the config it has: a config it pulls prices the cart again.
      queryKey: [...orpc.orders.preview.queryKey({ input }), pulledAt],
    }),
    enabled: !saved && input.items.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const lines: PricedLine[] = saved ? saved.items : (preview?.lines ?? []);
  const byId = new Map(lines.map((line) => [line.id, line]));
  const coupon = lines.flatMap((line) => line.discounts).find((one) => one.kind === 'coupon');

  // The cashier's direct discount comes off what plans and a coupon left of the sold lines.
  const directBase = lines
    .filter((line) => !line.isPackage && !line.isBonus)
    .reduce((sum, line) => {
      const gross = Math.round(line.quantity * line.unitPrice);
      const direct = line.discounts.find((one) => one.kind === 'direct')?.percent ?? 0;

      return sum + gross - line.discount + Math.round((gross * direct) / 100);
    }, 0);

  return {
    total: cart.length ? (saved?.totalAmount ?? preview?.total ?? listTotal) : 0,
    lineOf: (item: { id?: string; key: string }) => byId.get(item.id ?? item.key),
    /** What the cashier's direct discount is a percent of: the list total until the hub prices it. */
    directBase: lines.length ? directBase : listTotal,
    /** The free units pricing plans give, which the hub adds on each save. */
    bonuses: cart.length ? lines.filter((line) => line.isBonus) : [],
    couponTitle: (saved ? coupon?.title : preview?.coupon?.title) ?? null,
    couponError: saved ? null : (preview?.couponError ?? null),
    /** The sales API couldn't be asked about pricing plans: the cart is at the config's prices. */
    pricingSkipped: saved ? saved.pricingSkipped : (preview?.pricingSkipped ?? false),
  };
};
