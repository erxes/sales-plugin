import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import type { ItemStatus, Product } from '@/lib/types';

/** A line of the cart: what the till will save, with the id of the order line it came from. */
export interface CartItem {
  /** The cart's own key for the line. */
  key: string;
  /** The saved order line's id, once saved. */
  id?: string;
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  isTake: boolean;
  description: string;
  status: ItemStatus;
  /** What pricing plans took off each unit at the last save, and which plans. */
  planUnitDiscount: number;
  planNames: string[];
}

export const cartAtom = atomWithStorage<CartItem[]>('cart', []);

/** Whether the cart has changes the hub doesn't have yet. */
export const cartChangedAtom = atomWithStorage('cartChanged', false);

/** The cart's total less what pricing plans took off at the last save, as the hub prices it. */
export const cartTotalAtom = atom((get) =>
  get(cartAtom).reduce(
    (sum, item) =>
      sum +
      Math.round(item.quantity * item.unitPrice) -
      Math.round(item.quantity * item.planUnitDiscount),
    0,
  ),
);

const nameOf = (product: Product) =>
  product.code ? `${product.code} - ${product.name}` : product.name;

/** One more of the product: on its open line, else a new line at the top. */
export const addToCartAtom = atom(null, (get, set, product: Product) => {
  const cart = get(cartAtom);

  const open = cart.find(
    (item) =>
      item.productId === product.id && item.status !== 'done' && !item.isTake && !item.description,
  );

  set(cartChangedAtom, true);

  if (open) {
    set(cartAtom, [
      { ...open, quantity: open.quantity + 1 },
      ...cart.filter((item) => item.key !== open.key),
    ]);

    return;
  }

  set(cartAtom, [
    {
      key: crypto.randomUUID(),
      productId: product.id,
      name: nameOf(product),
      unitPrice: product.price,
      quantity: 1,
      isTake: false,
      description: '',
      status: 'new',
      planUnitDiscount: 0,
      planNames: [],
    },
    ...cart,
  ]);
});

/** Changes a line; a quantity below what is left (0, or -1 with fractions) removes it. */
export const updateCartAtom = atom(
  null,
  (
    get,
    set,
    change: Pick<CartItem, 'key'> & Partial<Pick<CartItem, 'quantity' | 'isTake' | 'description'>>,
  ) => {
    const { key, ...fields } = change;

    set(cartChangedAtom, true);

    if (fields.quantity !== undefined && fields.quantity <= 0) {
      set(
        cartAtom,
        get(cartAtom).filter((item) => item.key !== key),
      );

      return;
    }

    set(
      cartAtom,
      get(cartAtom).map((item) => (item.key === key ? { ...item, ...fields } : item)),
    );
  },
);
