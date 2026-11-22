import { ORPCError } from '@orpc/server';
import type { ClientConfig, PosPricing } from '@sales/api/pos-client';
import type { z } from 'zod';
import { addOnOf, productsById } from './catalog.ts';
import type { ItemInput, LineDiscount, OrderInput } from './shapes.ts';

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

/** What the POS's pricing plans give one cart item: off each unit, and the units given free. */
export type LinePricing = z.infer<typeof PosPricing>['lines'][number];

/**
 * What takes a percent off the sold lines, in this order: the pricing plans per cart item, a
 * coupon per product on what the plans left, and the cashier on the list total.
 */
export interface Discounts {
  /** What the plans give the item at this place in `items`. */
  pricingOf?: (itemIndex: number) => LinePricing | undefined;
  /** The coupon's campaign and the percent it takes off each product it covers. */
  coupon?: { title: string; percents: Map<string, number> } | null;
  /** The percent the cashier's direct discount takes off each sold line, from their total. */
  directOf?: (soldTotal: number) => number;
}

type Products = ReturnType<typeof productsById>;

const nameOf = (product: { code: string | null; name: string }) =>
  product.code ? `${product.code} - ${product.name}` : product.name;

/** The amount of a line before its discount, rounded to a whole minor unit. */
const grossOf = (line: { quantity: number; unitPrice: number }) =>
  Math.round(line.quantity * line.unitPrice);

/** What a line costs: its amount less its discount. */
const lineAmount = (line: Line) => grossOf(line) - line.discount;

const clampPercent = (percent: number) => Math.min(100, Math.max(0, percent));

/** The names of the plans that took something off, for the cashier to tell why. */
const planTitle = (pricing: LinePricing) =>
  [
    ...new Set(
      pricing.reasons
        .filter((reason) => reason.kind === 'discount' && reason.value !== 0)
        .map((reason) => reason.planName),
    ),
  ].join(' + ') || null;

/**
 * The parts of a sold line's discount, and their sum, which takes at most the whole line: the
 * plans' amount off each unit, the coupon's percent of what they left, the cashier's percent.
 */
const discountOn = (
  line: Line,
  pricing: LinePricing | undefined,
  coupon: Discounts['coupon'],
  direct: number,
) => {
  const planned =
    pricing && line.unitPrice > 0 ? clampPercent((pricing.value * 100) / line.unitPrice) : 0;

  const couponed = ((coupon?.percents.get(line.productId) ?? 0) * (100 - planned)) / 100;

  line.discounts = [
    ...(pricing && planned
      ? [
          {
            kind: 'pricing' as const,
            percent: planned,
            title: planTitle(pricing),
            reasons: pricing.reasons,
          },
        ]
      : []),
    ...(couponed
      ? [{ kind: 'coupon' as const, percent: couponed, title: coupon?.title ?? null }]
      : []),
    ...(direct ? [{ kind: 'direct' as const, percent: direct, title: null }] : []),
  ];
  line.discountPercent = clampPercent(planned + couponed + direct);
  line.discount = Math.round((grossOf(line) * line.discountPercent) / 100);
};

/** A cart item at the POS's price; unknown products and fractions a POS bans are refused. */
const soldLine = (config: ClientConfig, products: Products, item: ItemInput, taking: boolean) => {
  const product = products.get(item.productId);

  if (!product) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'Захиалгад байхгүй бараа байна: тохиргоогоо дахин татна уу',
    });
  }

  if (config.pos.banFractions && !Number.isInteger(item.quantity)) {
    throw new ORPCError('BAD_REQUEST', { message: `${product.name}: бутархай тоо оруулахгүй` });
  }

  const line: Line = {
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
  };

  return { line, addOn: line.isTake ? addOnOf(config, product) : undefined };
};

/** A line the hub adds at `unitPrice`, else the product's price; a product the POS lacks adds none. */
const extraLine = (products: Products, productId: string, quantity: number, unitPrice?: number) => {
  const product = products.get(productId);

  return product
    ? [
        {
          productId,
          name: nameOf(product),
          quantity,
          unitPrice: unitPrice ?? product.price,
          isPackage: true,
          isTake: true,
          description: null,
          status: 'done' as const,
          discountPercent: 0,
          discount: 0,
          discounts: [],
        },
      ]
    : [];
};

/** How many units of each product the plans give free, over every sold line. */
const bonusesOf = (pricings: (LinePricing | undefined)[]) => {
  const bonuses = new Map<string, number>();

  for (const productId of pricings.flatMap((pricing) => pricing?.bonusProductIds ?? [])) {
    bonuses.set(productId, (bonuses.get(productId) ?? 0) + 1);
  }

  return bonuses;
};

/**
 * The order's lines at the POS's prices less `discounts`, with what the hub adds: the units the
 * plans give free, a taken-away product's add-on, the delivery product, and the service charge on
 * the sold lines.
 */
export const pricedLines = (
  config: ClientConfig,
  input: Pick<OrderInput, 'items' | 'type'>,
  discounts: Discounts = {},
) => {
  const products = productsById(config);
  const taking = input.type === 'take' || input.type === 'delivery';
  const addOns = new Map<string, number>();

  const lines: Line[] = input.items.map((item) => {
    const { line, addOn } = soldLine(config, products, item, taking);

    if (addOn) addOns.set(addOn, (addOns.get(addOn) ?? 0) + item.quantity);

    return line;
  });

  const pricings = input.items.map((_item, index) => discounts.pricingOf?.(index));
  const direct = discounts.directOf?.(lines.reduce((sum, line) => sum + grossOf(line), 0)) ?? 0;

  lines.forEach((line, index) => discountOn(line, pricings[index], discounts.coupon, direct));

  for (const [productId, quantity] of bonusesOf(pricings)) {
    lines.push(...extraLine(products, productId, quantity, 0));
  }

  for (const [productId, quantity] of addOns)
    lines.push(...extraLine(products, productId, quantity));

  const deliveryProductId = config.pos.deliveryConfig['productId'];

  if (input.type === 'delivery' && typeof deliveryProductId === 'string')
    lines.push(...extraLine(products, deliveryProductId, 1));

  const { serviceChargePercent, serviceChargeProductId } = config.pos;

  if (serviceChargePercent > 0 && serviceChargeProductId) {
    const subtotal = lines.reduce((sum, line) => sum + lineAmount(line), 0);

    lines.push(
      ...extraLine(
        products,
        serviceChargeProductId,
        1,
        Math.round((subtotal * serviceChargePercent) / 100),
      ),
    );
  }

  return { lines, total: lines.reduce((sum, line) => sum + lineAmount(line), 0) };
};
