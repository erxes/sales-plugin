import { useAtomValue } from 'jotai';
import type { Inputs } from '@sales/pos-server';
import { useDebounce } from 'use-debounce';
import { cartAtom } from '@/store/cart.store';
import {
  activeOrderIdAtom,
  buyerAtom,
  couponCodeAtom,
  descriptionAtom,
  directDiscountAtom,
  directIsAmountAtom,
  dueAtAtom,
  isPreAtom,
  orderTypeAtom,
  slotCodeAtom,
} from '@/store/order.store';

/**
 * The cart and the order's fields as the hub saves or prices them. A new line goes with the
 * cart's key for its id, so a priced line finds its cart line.
 */
export const useOrderInput = () => {
  const cart = useAtomValue(cartAtom);
  const id = useAtomValue(activeOrderIdAtom);
  const type = useAtomValue(orderTypeAtom);
  const slotCode = useAtomValue(slotCodeAtom);
  const description = useAtomValue(descriptionAtom);
  const isPre = useAtomValue(isPreAtom);
  const dueAt = useAtomValue(dueAtAtom);
  const buyer = useAtomValue(buyerAtom);
  const directDiscount = useAtomValue(directDiscountAtom);
  const directIsAmount = useAtomValue(directIsAmountAtom);
  const couponCode = useAtomValue(couponCodeAtom);

  return {
    id: id ?? undefined,
    type,
    slotCode,
    description: description || null,
    isPre,
    dueAt: isPre && dueAt ? new Date(dueAt) : null,
    buyerType: buyer?.kind ?? null,
    buyerId: buyer?.id ?? null,
    buyerName: buyer?.name ?? null,
    directDiscount,
    directIsAmount,
    couponCode,
    items: cart.map((item) => ({
      id: item.id ?? item.key,
      productId: item.productId,
      quantity: item.quantity,
      isTake: item.isTake,
      description: item.description || null,
      status: item.status,
    })),
  } satisfies Inputs['orders']['save'];
};

const sameJson = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** The order input once the cashier stops changing it, for what the hub works out from it. */
export const useSettledOrderInput = () => {
  const typed = useOrderInput();
  const [settled] = useDebounce(typed, 200, { equalityFn: sameJson });

  return settled;
};
