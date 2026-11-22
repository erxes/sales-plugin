import { PosPricing, type PosPricingQuery } from '@sales/api/pos-client';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { SALE_TYPES } from '#/db/schema.ts';
import { logger } from '#/logger.ts';
import { productsById } from './catalog.ts';
import { type Bonus, type LinePlan, linesToPrice } from './lines.ts';
import type { Till } from './save.ts';
import type { OrderInput } from './shapes.ts';

// Pricing plans need the internet: offline, the till sells at the config's prices, whose POS
// base plans sync already baked in, and tells the cashier the rest were not applied.

/** How long a save waits for the sales API before it sells at the config's prices. */
const PRICING_TIMEOUT = 5_000;

type Answer = z.infer<typeof PosPricing>['lines'][number];

/** What pricing plans give a sale: each line's by its key, and the free units. */
export interface Pricing {
  plans: Map<string, LinePlan>;
  bonuses: Bonus[];
  /** The sales API could not be asked: the sale is at the config's prices. */
  skipped: boolean;
}

const none = (skipped: boolean): Pricing => ({ plans: new Map(), bonuses: [], skipped });

/** The plans that gave the line a discount, or its free units, each named once. */
const namesOf = (line: Answer, kind: 'discount' | 'bonus') => [
  ...new Set(
    line.reasons
      .filter((reason) => reason.kind === kind && (kind === 'bonus' || reason.value !== 0))
      .map((reason) => reason.planName),
  ),
];

/** The free units the answer gives, by product; one the POS doesn't sell can't be given. */
const bonusesOf = (till: Till, lines: Answer[]) => {
  const products = productsById(till.config);
  const bonuses = new Map<string, Bonus>();

  for (const line of lines) {
    for (const productId of line.bonusProductIds) {
      const bonus = bonuses.get(productId) ?? { productId, quantity: 0, planNames: [] };

      bonuses.set(productId, {
        ...bonus,
        quantity: bonus.quantity + 1,
        planNames: [...new Set([...bonus.planNames, ...namesOf(line, 'bonus')])],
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
  createdAt?: Date,
): Promise<Pricing> => {
  if (!SALE_TYPES.includes(input.type)) return none(false);

  // Each line is asked by its place in the query and answered by the key the hub prices it by.
  const lines = new Map(linesToPrice(till.config, input).map((line, index) => [`${index}`, line]));

  const query: PosPricingQuery = {
    orderCreatedAt: createdAt,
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

  const answer = await callSales(till.token, '/pricing', PosPricing, query, PRICING_TIMEOUT).catch(
    (error: unknown) => {
      logger.warn(
        { err: error, posId: till.posId },
        'pricing plans not applied: the sale is at the config’s prices',
      );

      return null;
    },
  );

  if (!answer) return none(true);

  const answered = answer.lines.flatMap((line) => {
    const asked = lines.get(line.itemId);

    return asked ? [{ key: asked.key, line }] : [];
  });

  return {
    plans: new Map(
      answered.map(({ key, line }) => [
        key,
        { value: line.value, names: namesOf(line, 'discount') },
      ]),
    ),
    bonuses: bonusesOf(
      till,
      answered.map(({ line }) => line),
    ),
    skipped: false,
  };
};
