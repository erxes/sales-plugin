import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import type { Order, OrderType } from '@/lib/types';
import { activeOrderIdAtom, cartAtom, cartChangedAtom } from './cart.store';
import { draftCartIdAtom } from './cartAudit.store';
import { checkoutDialogOpenAtom, currentPaymentTypeAtom, selectedTabAtom } from './ui.store';

// The order being made outlives a reload like its cart, so saving after one keeps them.
export const orderTypeAtom = atomWithStorage<OrderType>('orderType', 'eat');
export const slotCodeAtom = atomWithStorage<string | null>('slotCode', null);
export const descriptionAtom = atomWithStorage('orderDescription', '');
export const isPreAtom = atomWithStorage('isPre', false);
export const dueAtAtom = atomWithStorage('dueAt', '');

/** The cashier's discount on the order: a percent, or an amount in minor units. */
export const directDiscountAtom = atomWithStorage('directDiscount', 0);
export const directIsAmountAtom = atomWithStorage('directIsAmount', false);

/** The loyalty coupon's code on the order; the hub checks it online whenever it prices the cart. */
export const couponCodeAtom = atomWithStorage<string | null>('couponCode', null);

/** Who buys: a core customer or company the cashier picked. */
export interface Buyer {
  id: string;
  kind: 'customer' | 'company';
  name: string;
  /** A company's code: its registration number, when it is one. */
  code?: string | null;
}

export const buyerAtom = atomWithStorage<Buyer | null>('buyer', null);

/** Clears the till for the next order. */
export const setInitialAtom = atom(null, (_get, set, firstType?: OrderType) => {
  set(cartAtom, []);
  set(cartChangedAtom, false);
  set(activeOrderIdAtom, null);
  set(draftCartIdAtom, null);
  set(orderTypeAtom, firstType ?? 'eat');
  set(slotCodeAtom, null);
  set(descriptionAtom, '');
  set(isPreAtom, false);
  set(dueAtAtom, '');
  set(directDiscountAtom, 0);
  set(couponCodeAtom, null);
  set(buyerAtom, null);
  set(checkoutDialogOpenAtom, false);
  set(currentPaymentTypeAtom, null);
  set(selectedTabAtom, 'slots');
});

/**
 * Lets go of an open order the hub doesn't have (its data was reset, or the till moved to another
 * POS): the cart stays and saves as a new order. Gives each dropped line id's cart key.
 */
export const forgetOrderAtom = atom(null, (get, set) => {
  const cart = get(cartAtom);

  set(activeOrderIdAtom, null);
  set(
    cartAtom,
    cart.map(({ id: _id, ...item }) => item),
  );

  return new Map(cart.flatMap((item) => (item.id ? [[item.id, item.key]] : [])));
});

/** Opens a saved order in the till: its lines become the cart, keeping the keys of lines it had. */
export const openOrderAtom = atom(null, (get, set, order: Order) => {
  const known = new Map(get(cartAtom).flatMap((item) => (item.id ? [[item.id, item.key]] : [])));
  // The hub adds its own lines and the free units plans give on every save.
  const lines = order.items.filter((item) => !item.isPackage && !item.isBonus);
  const sameOrder = get(activeOrderIdAtom) === order.id || !get(activeOrderIdAtom);
  // A cart just saved comes back line for line: its lines keep their keys.
  const drafts = sameOrder && get(cartAtom).length === lines.length ? get(cartAtom) : [];

  set(activeOrderIdAtom, order.id);
  set(orderTypeAtom, order.type);
  set(slotCodeAtom, order.slotCode);
  set(descriptionAtom, order.description ?? '');
  set(isPreAtom, order.isPre);
  set(dueAtAtom, order.dueAt ? order.dueAt.toISOString().slice(0, 16) : '');
  set(directDiscountAtom, order.directDiscount);

  if (order.directDiscount) set(directIsAmountAtom, order.directIsAmount);

  set(couponCodeAtom, order.couponCode);

  set(
    buyerAtom,
    order.buyerId && (order.buyerType === 'customer' || order.buyerType === 'company')
      ? { id: order.buyerId, kind: order.buyerType, name: order.buyerName ?? '' }
      : null,
  );
  set(cartChangedAtom, false);
  set(
    cartAtom,
    lines.map((item, index) => ({
      key: known.get(item.id) ?? drafts[index]?.key ?? item.id,
      id: item.id,
      productId: item.productId,
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      isTake: item.isTake,
      description: item.description ?? '',
      status: item.status,
    })),
  );
});
