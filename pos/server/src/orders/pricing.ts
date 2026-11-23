import { type PosCheck, PosPricing } from '@sales/api/pos-client';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { db } from '#/db/client.ts';
import { orders, SALE_TYPES } from '#/db/schema.ts';
import { logger } from '#/logger.ts';
import { productsById } from './catalog.ts';
import { type Bonus, type LinePlan, linesToPrice } from './lines.ts';
import type { Till } from './save.ts';
import type { OrderInput } from './shapes.ts';

// Pricing plans beyond the POS base plans (which the config's prices hold) are the sales API's: the
// hub asks what they give each time it prices a sale, saving or previewing it. Offline, the till
// sells at the config's prices and tells the cashier the rest were not applied.

/** How long pricing a sale waits on the sales API before selling at the config's prices. */
const PRICING_WAIT_MS = 5_000;

type Answer = z.infer<typeof PosPricing>['lines'][number];

/** What pricing plans give a sale: each line's by its key, and the free units. */
export interface Pricing {
  plans: Map<string, LinePlan>;
  bonuses: Bonus[];
  /** The sales API could not be asked: the sale is at the config's prices. */
  skipped: boolean;
}

const none = (skipped: boolean): Pricing => ({ plans: new Map(), bonuses: [], skipped });

/** When the hub's order began, for plans whose schedule reads it; none for a new order. */
export const orderStart = async (posId: string, id: string | undefined) => {
  if (!id) return undefined;

  const [order] = await db
    .select({ createdAt: orders.createdAt })
    .from(orders)
    .where(and(eq(orders.posId, posId), eq(orders.id, id)));

  return order?.createdAt;
};

/** The plans behind these reasons, each named once. */
const namesOf = (reasons: Answer['reasons']) => [
  ...new Set(reasons.map((reason) => reason.planName)),
];

/** What the plans give the line off each unit, the ones that took something off, and why. */
const planOf = (line: Answer): LinePlan => {
  const reasons = line.reasons.filter((reason) => reason.kind === 'discount');

  return {
    value: line.value,
    title: namesOf(reasons.filter((reason) => reason.value !== 0)).join(' + ') || null,
    reasons,
  };
};

/** The free units the answer gives, by product; one the POS doesn't sell can't be given. */
const bonusesOf = (till: Till, lines: Answer[]) => {
  const products = productsById(till.config);
  const bonuses = new Map<string, Bonus>();

  for (const line of lines) {
    const names = namesOf(line.reasons.filter((reason) => reason.kind === 'bonus'));

    for (const productId of line.bonusProductIds) {
      const bonus = bonuses.get(productId) ?? { productId, quantity: 0, planNames: [] };

      bonuses.set(productId, {
        ...bonus,
        quantity: bonus.quantity + 1,
        planNames: [...new Set([...bonus.planNames, ...names])],
      });
    }
  }

  return [...bonuses.values()].filter((bonus) => {
    if (products.has(bonus.productId)) return true;

    logger.warn(
      { posId: till.posId, productId: bonus.productId },
      'a pricing plan gives a product the POS does not sell: it is left out',
    );

    return false;
  });
};

/**
 * Asks the sales API what pricing plans give a sale beyond the POS base plans in its prices: the
 * cashier's lines and the hub's add-ons, at the POS's prices, with the buyer and, for an order
 * saved before, when it began. Offline or failing, it gives nothing and says it was skipped.
 */
export const priceSale = async (
  till: Till,
  input: OrderInput,
  startedAt?: Date,
): Promise<Pricing> => {
  if (!SALE_TYPES.includes(input.type)) return none(false);

  // Each line is asked by its place in the query and answered by the key the hub prices it by.
  const lines = new Map(linesToPrice(till.config, input).map((line, index) => [`${index}`, line]));

  const query: z.input<typeof PosCheck> = {
    orderCreatedAt: startedAt,
    totalAmount: [...lines.values()].reduce((sum, line) => sum + line.gross, 0),
    customer: input.buyerId
      ? { type: input.buyerType ?? 'customer', id: input.buyerId }
      : undefined,
    items: [...lines].map(([itemId, line]) => ({
      itemId,
      productId: line.productId,
      quantity: line.quantity,
      price: line.unitPrice,
    })),
  };

  const answer = await callSales(till.token, '/pricing', PosPricing, query, {
    timeoutMs: PRICING_WAIT_MS,
  }).catch((error: unknown) => {
    logger.warn(
      { err: error, posId: till.posId },
      'pricing plans not applied: the sale is at the config’s prices',
    );

    return null;
  });

  if (!answer) return none(true);

  const answered = answer.lines.flatMap((line) => {
    const asked = lines.get(line.itemId);

    return asked ? [{ key: asked.key, line }] : [];
  });

  return {
    plans: new Map(answered.map(({ key, line }) => [key, planOf(line)])),
    bonuses: bonusesOf(
      till,
      answered.map(({ line }) => line),
    ),
    skipped: false,
  };
};
