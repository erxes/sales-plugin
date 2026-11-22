import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import { addOnOf, productsById } from './catalog.ts';
import type { LineDiscount, OrderInput } from './shapes.ts';

/** A line as the hub keeps it, before it has an order. */
export interface Line {
  id?: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  isPackage: boolean;
  isTake: boolean;
  description: string | null;
  status: 'new' | 'confirm' | 'done';
  /** The line's discount: its percent and amount, in minor units, and what makes them up. */
  discountPercent: number;
  discount: number;
  discounts: LineDiscount[];
}

/** What takes a percent off the sold lines: a coupon per product, the cashier on their total. */
export interface Discounts {
  /** The coupon's campaign and the percent it takes off each product it covers. */
  coupon?: { title: string; percents: Map<string, number> } | null;
  /** The percent the cashier's direct discount takes off each sold line, from their total. */
  directOf?: (soldTotal: number) => number;
}

const nameOf = (product: { code: string | null; name: string }) =>
  product.code ? `${product.code} - ${product.name}` : product.name;

/** The amount of a line before its discount, rounded to a whole minor unit. */
const grossOf = (line: { quantity: number; unitPrice: number }) =>
  Math.round(line.quantity * line.unitPrice);

/** What a line costs: its amount less its discount. */
const lineAmount = (line: Line) => grossOf(line) - line.discount;

/** The parts of a sold line's discount, and their sum, which takes at most the whole line. */
const discountOn = (line: Line, coupon: Discounts['coupon'], direct: number) => {
  const couponPercent = coupon?.percents.get(line.productId) ?? 0;

  line.discounts = [
    ...(couponPercent
      ? [{ kind: 'coupon' as const, percent: couponPercent, title: coupon?.title ?? null }]
      : []),
    ...(direct ? [{ kind: 'direct' as const, percent: direct, title: null }] : []),
  ];
  line.discountPercent = Math.min(100, couponPercent + direct);
  line.discount = Math.round((grossOf(line) * line.discountPercent) / 100);
};

/**
 * The order's lines at the POS's prices, with what the hub adds: a taken-away product's add-on,
 * the delivery product, and the service charge, which counts the sold lines after `discounts`.
 * Unknown products and fractions a POS bans are refused.
 */
export const pricedLines = (
  config: ClientConfig,
  input: Pick<OrderInput, 'items' | 'type'>,
  discounts: Discounts = {},
) => {
  const products = productsById(config);
  const taking = input.type === 'take' || input.type === 'delivery';
  const lines: Line[] = [];
  const addOns = new Map<string, number>();

  for (const item of input.items) {
    const product = products.get(item.productId);

    if (!product) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'Захиалгад байхгүй бараа байна: тохиргоогоо дахин татна уу',
      });
    }

    if (config.pos.banFractions && !Number.isInteger(item.quantity)) {
      throw new ORPCError('BAD_REQUEST', { message: `${product.name}: бутархай тоо оруулахгүй` });
    }

    lines.push({
      id: item.id,
      productId: product.id,
      name: nameOf(product),
      quantity: item.quantity,
      unitPrice: product.price,
      isPackage: false,
      isTake: taking || item.isTake,
      description: item.description ?? null,
      status: item.status ?? 'new',
      discountPercent: 0,
      discount: 0,
      discounts: [],
    });

    const addOn = taking || item.isTake ? addOnOf(config, product) : undefined;

    if (addOn) addOns.set(addOn, (addOns.get(addOn) ?? 0) + item.quantity);
  }

  const extra = (productId: string, quantity: number, unitPrice?: number) => {
    const product = products.get(productId);

    if (product) {
      lines.push({
        productId,
        name: nameOf(product),
        quantity,
        unitPrice: unitPrice ?? product.price,
        isPackage: true,
        isTake: true,
        description: null,
        status: 'done',
        discountPercent: 0,
        discount: 0,
        discounts: [],
      });
    }
  };

  const direct = discounts.directOf?.(lines.reduce((sum, line) => sum + grossOf(line), 0)) ?? 0;

  for (const line of lines) discountOn(line, discounts.coupon, direct);

  for (const [productId, quantity] of addOns) extra(productId, quantity);

  const deliveryProductId = config.pos.deliveryConfig['productId'];

  if (input.type === 'delivery' && typeof deliveryProductId === 'string')
    extra(deliveryProductId, 1);

  const { serviceChargePercent, serviceChargeProductId } = config.pos;

  if (serviceChargePercent > 0 && serviceChargeProductId) {
    const subtotal = lines.reduce((sum, line) => sum + lineAmount(line), 0);

    extra(serviceChargeProductId, 1, Math.round((subtotal * serviceChargePercent) / 100));
  }

  return { lines, total: lines.reduce((sum, line) => sum + lineAmount(line), 0) };
};
