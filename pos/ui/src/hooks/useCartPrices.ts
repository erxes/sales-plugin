import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { orpc } from '@/lib/orpc';
import type { OrderItem } from '@/lib/types';
import { cartAtom, cartChangedAtom, cartTotalAtom } from '@/store/cart.store';
import { useActiveOrder } from './useActiveOrder';
import { useSettledOrderInput } from './useOrderInput';

/** A line as the hub priced it. */
export type PricedLine = Pick<
  OrderItem,
  'productId' | 'unitPrice' | 'quantity' | 'discountPercent' | 'discount' | 'discounts'
> & { id?: string };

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

  const { data: preview } = useQuery({
    ...orpc.orders.preview.queryOptions({ input }),
    enabled: !saved && input.items.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const lines: PricedLine[] = saved ? saved.items : (preview?.lines ?? []);
  const byId = new Map(lines.map((line) => [line.id, line]));
  const coupon = lines.flatMap((line) => line.discounts).find((one) => one.kind === 'coupon');

  return {
    total: cart.length ? (saved?.totalAmount ?? preview?.total ?? listTotal) : 0,
    lineOf: (item: { id?: string; key: string }) => byId.get(item.id ?? item.key),
    couponTitle: (saved ? coupon?.title : preview?.coupon?.title) ?? null,
    couponError: saved ? null : (preview?.couponError ?? null),
    /** Why the plans couldn't price the cart, which then sells at the config's prices. */
    pricingError: saved ? null : (preview?.pricingError ?? null),
  };
};
