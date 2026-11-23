import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import type { z } from 'zod';
import { addOnOf, productsById } from './catalog.ts';
import type { ItemInput, LineDiscount, OrderInput, PricedLine } from './shapes.ts';

type ItemStatus = NonNullable<ItemInput['status']>;

/** A line as the hub keeps it, before it has an order. */
export type Line = z.infer<typeof PricedLine>;

type PricingReason = NonNullable<LineDiscount['reasons']>[number];

/**
 * What pricing plans give a line: `value` off each unit (below zero, the price rises), the plans'
 * names, and why each priced it.
 */
export interface LinePlan {
  value: number;
  title: string | null;
  reasons: PricingReason[];
}

/** A cashier's line: `source` is its place in the cart they saved, which pricing answers by. */
type SaleItem = ItemInput & { source?: number };

/** Free units of a product that pricing plans give, and which plans. */
export interface Bonus {
  id?: string | undefined;
  productId: string;
  quantity: number;
  status?: ItemStatus;
  planNames: string[];
}

/** A sale the hub prices: the cashier's lines and what plans give free. */
export interface Sale {
  type: OrderInput['type'];
  items: SaleItem[];
  bonuses: Bonus[];
}

/**
 * What comes off the sold lines, in this order: pricing plans by each line's key, a coupon's
 * percent per product on what the plans left, then the cashier's direct discount on what is left.
 */
export interface Discounts {
  plans?: Map<string, LinePlan>;
  /** The coupon's campaign and the percent it takes off each product it covers. */
  coupon?: { title: string; percents: Map<string, number> } | null;
  /** The percent the cashier's direct discount takes off each sold line, from what is left of them. */
  directOf?: (left: number) => number;
}

/** A line with the key its pricing answers to. */
interface Keyed {
  key: string;
  line: Line;
}

const nameOf = (product: { code: string | null; name: string }) =>
  product.code ? `${product.code} - ${product.name}` : product.name;

/** The amount of a line before its discount, rounded to a whole minor unit. */
const grossOf = (line: { quantity: number; unitPrice: number }) =>
  Math.round(line.quantity * line.unitPrice);

/** What a line costs: its amount less its discount. */
const lineAmount = (line: Line) => grossOf(line) - line.discount;

/** Whether all of an order of this type leaves the shop. */
const takesAway = (type: Sale['type']) => type === 'take' || type === 'delivery';

/** A line's discount fields before any discount. */
const undiscounted = () => ({ discountPercent: 0, discount: 0, discounts: [] });

/** Takes `amount` off the line as one part of its discount, kept with its percent of the line. */
const takeOff = (line: Line, part: Omit<LineDiscount, 'percent'>, amount: number) => {
  const gross = grossOf(line);

  line.discount += amount;
  line.discounts.push({ ...part, percent: gross > 0 ? (amount * 100) / gross : 0 });
};

/**
 * The sale's lines at the POS's prices, before any discount: the cashier's, and the lines the hub
 * adds for them, a taken-away product's add-on and the delivery product. Unknown products and
 * fractions a POS bans are refused.
 */
const listLines = (config: ClientConfig, sale: Pick<Sale, 'type' | 'items'>) => {
  const products = productsById(config);
  const taking = takesAway(sale.type);
  const sold: Keyed[] = [];
  const added: Keyed[] = [];
  const addOns = new Map<string, number>();

  for (const [index, item] of sale.items.entries()) {
    const product = products.get(item.productId);

    if (!product) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'Захиалгад байхгүй бараа байна: тохиргоогоо дахин татна уу',
      });
    }

    if (config.pos.banFractions && !Number.isInteger(item.quantity)) {
      throw new ORPCError('BAD_REQUEST', { message: `${product.name}: бутархай тоо оруулахгүй` });
    }

    sold.push({
      key: String(item.source ?? index),
      line: {
        id: item.id,
        productId: product.id,
        name: nameOf(product),
        quantity: item.quantity,
        unitPrice: product.price,
        isPackage: false,
        isTake: taking || item.isTake,
        isBonus: false,
        description: item.description ?? null,
        status: item.status ?? 'new',
        ...undiscounted(),
      },
    });

    const addOn = taking || item.isTake ? addOnOf(config, product) : undefined;

    if (addOn) addOns.set(addOn, (addOns.get(addOn) ?? 0) + item.quantity);
  }

  const add = (key: string, productId: string, quantity: number) => {
    const product = products.get(productId);

    if (product) {
      added.push({
        key,
        line: {
          productId,
          name: nameOf(product),
          quantity,
          unitPrice: product.price,
          isPackage: true,
          isTake: true,
          isBonus: false,
          description: null,
          status: 'done',
          ...undiscounted(),
        },
      });
    }
  };

  for (const [productId, quantity] of addOns) add(`addOn:${productId}`, productId, quantity);

  const deliveryProductId = config.pos.deliveryConfig['productId'];

  if (sale.type === 'delivery' && typeof deliveryProductId === 'string') {
    add('delivery', deliveryProductId, 1);
  }

  return { sold, added };
};

/** The lines pricing plans price, at the POS's prices, each with the key the answer goes to. */
export const linesToPrice = (config: ClientConfig, sale: Pick<Sale, 'type' | 'items'>) => {
  const { sold, added } = listLines(config, sale);

  return [...sold, ...added].map(({ key, line }) => ({
    key,
    productId: line.productId,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    gross: grossOf(line),
  }));
};

/**
 * The line with its plan: the value off each unit, never below zero, or a higher unit price. A
 * plan that changes the price stays on the line, for the till to say why.
 */
const withPlan = (line: Line, plan: LinePlan | undefined): Line => {
  if (!plan) return line;

  const part = { kind: 'pricing' as const, title: plan.title, reasons: plan.reasons };
  const rise = Math.round(-plan.value);

  if (rise > 0) {
    const risen = { ...line, unitPrice: line.unitPrice + rise };

    takeOff(risen, part, 0);

    return risen;
  }

  const off = Math.round(Math.min(plan.value, line.unitPrice) * line.quantity);

  if (off > 0) takeOff(line, part, off);

  return line;
};

/** The free units plans give, as lines the cashier can't edit; a product the POS lacks adds none. */
const bonusLines = (config: ClientConfig, sale: Sale): Line[] => {
  const products = productsById(config);

  return sale.bonuses.flatMap((bonus) => {
    const product = products.get(bonus.productId);

    if (!product) return [];

    const line: Line = {
      id: bonus.id,
      productId: product.id,
      name: nameOf(product),
      quantity: bonus.quantity,
      unitPrice: product.price,
      isPackage: false,
      isTake: takesAway(sale.type),
      isBonus: true,
      description: null,
      status: bonus.status ?? 'new',
      ...undiscounted(),
    };

    takeOff(line, { kind: 'pricing', title: bonus.planNames.join(' + ') || null }, grossOf(line));

    return [line];
  });
};

/**
 * The order's lines: the cashier's at the POS's prices less `discounts`, the free units plans
 * give, then the hub's add-ons and delivery, which plans price too, and the service charge.
 */
export const pricedLines = (config: ClientConfig, sale: Sale, discounts: Discounts = {}) => {
  const products = productsById(config);
  const { sold, added } = listLines(config, sale);
  const lines = sold.map(({ key, line }) => withPlan(line, discounts.plans?.get(key)));

  for (const line of lines) {
    const percent = discounts.coupon?.percents.get(line.productId) ?? 0;
    const off = Math.round((lineAmount(line) * percent) / 100);

    if (off > 0) takeOff(line, { kind: 'coupon', title: discounts.coupon?.title ?? null }, off);
  }

  const direct = discounts.directOf?.(lines.reduce((sum, line) => sum + lineAmount(line), 0)) ?? 0;

  for (const line of lines) {
    const off = Math.round((lineAmount(line) * direct) / 100);

    if (off > 0) takeOff(line, { kind: 'direct', title: null }, off);
  }

  lines.push(
    ...bonusLines(config, sale),
    ...added.map(({ key, line }) => withPlan(line, discounts.plans?.get(key))),
  );

  const { serviceChargePercent, serviceChargeProductId } = config.pos;
  const service = serviceChargeProductId ? products.get(serviceChargeProductId) : undefined;

  if (serviceChargePercent > 0 && service) {
    const subtotal = lines.reduce((sum, line) => sum + lineAmount(line), 0);

    lines.push({
      productId: service.id,
      name: nameOf(service),
      quantity: 1,
      unitPrice: Math.round((subtotal * serviceChargePercent) / 100),
      isPackage: true,
      isTake: true,
      isBonus: false,
      description: null,
      status: 'done',
      ...undiscounted(),
    });
  }

  for (const line of lines) {
    const gross = grossOf(line);

    line.discountPercent = gross > 0 ? (line.discount * 100) / gross : 0;
  }

  return { lines, total: lines.reduce((sum, line) => sum + lineAmount(line), 0) };
};
