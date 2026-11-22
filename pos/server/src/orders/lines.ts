import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import { addOnOf, productsById } from './catalog.ts';
import type { ItemInput, OrderInput } from './shapes.ts';

type ItemStatus = NonNullable<ItemInput['status']>;

/** A line as the hub keeps it, before it has an order. */
export interface Line {
  id?: string | undefined;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  isPackage: boolean;
  isTake: boolean;
  isBonus: boolean;
  description: string | null;
  status: ItemStatus;
  /** The whole discount in minor units, pricing plans' then the cashier's, and its percent. */
  discountPercent: number;
  discount: number;
  /** What pricing plans took off, a part of `discount`, and which plans. */
  planDiscount: number;
  planNames: string[];
}

/** What pricing plans give a line: `value` off each unit (below zero, the price rises), and which plans. */
export interface LinePlan {
  value: number;
  names: string[];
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
const undiscounted = () => ({ discountPercent: 0, discount: 0, planDiscount: 0, planNames: [] });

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

/** The line with its plan: the value off each unit, never below zero, or a higher unit price. */
const withPlan = (line: Line, plan: LinePlan | undefined): Line => {
  if (!plan) return line;

  const rise = Math.round(-plan.value);

  if (rise > 0) return { ...line, unitPrice: line.unitPrice + rise, planNames: plan.names };

  const planDiscount = Math.round(Math.min(plan.value, line.unitPrice) * line.quantity);

  return planDiscount > 0
    ? { ...line, planDiscount, discount: planDiscount, planNames: plan.names }
    : line;
};

/**
 * The order's lines: the cashier's at the POS's prices less what pricing plans take off each unit,
 * the free units plans give, then the hub's add-ons, delivery and service charge. `discountOf`
 * gives the percent the cashier's direct discount takes off what plans left of each sold line,
 * from what they left in total.
 */
export const pricedLines = (
  config: ClientConfig,
  sale: Sale,
  plans: Map<string, LinePlan>,
  discountOf: (left: number) => number,
) => {
  const products = productsById(config);
  const { sold, added } = listLines(config, sale);
  const lines = sold.map(({ key, line }) => withPlan(line, plans.get(key)));
  const percent = discountOf(lines.reduce((sum, line) => sum + lineAmount(line), 0));

  for (const line of lines) {
    const left = lineAmount(line);

    line.discount += Math.round((left * percent) / 100);
  }

  for (const bonus of sale.bonuses) {
    const product = products.get(bonus.productId);

    if (product) {
      const gross = grossOf({ quantity: bonus.quantity, unitPrice: product.price });

      lines.push({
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
        discountPercent: 0,
        discount: gross,
        planDiscount: gross,
        planNames: bonus.planNames,
      });
    }
  }

  lines.push(...added.map(({ key, line }) => withPlan(line, plans.get(key))));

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
