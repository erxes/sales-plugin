import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import { addOnOf, productsById } from './catalog.ts';
import type { OrderInput } from './shapes.ts';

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
  /** The cashier's direct discount on the line: its percent and amount, in minor units. */
  discountPercent: number;
  discount: number;
}

const nameOf = (product: { code: string | null; name: string }) =>
  product.code ? `${product.code} - ${product.name}` : product.name;

/** The amount of a line before its discount, rounded to a whole minor unit. */
const grossOf = (line: { quantity: number; unitPrice: number }) =>
  Math.round(line.quantity * line.unitPrice);

/** What a line costs: its amount less its discount. */
const lineAmount = (line: Line) => grossOf(line) - line.discount;

/**
 * The order's lines at the POS's prices, with what the hub adds: a taken-away product's add-on,
 * the delivery product, and the service charge. `discountOf` gives the percent the cashier's
 * direct discount takes off each sold line, from their total. Unknown products and fractions a
 * POS bans are refused.
 */
export const pricedLines = (
  config: ClientConfig,
  input: Pick<OrderInput, 'items' | 'type'>,
  discountOf: (soldTotal: number) => number = () => 0,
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
      });
    }
  };

  const percent = discountOf(lines.reduce((sum, line) => sum + grossOf(line), 0));

  for (const line of lines) {
    line.discountPercent = percent;
    line.discount = Math.round((grossOf(line) * percent) / 100);
  }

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
