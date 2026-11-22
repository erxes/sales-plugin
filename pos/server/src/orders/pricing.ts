import { ORPCError } from '@orpc/server';
import { type PosCheck, PosPricing } from '@sales/api/pos-client';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { db } from '#/db/client.ts';
import { orders } from '#/db/schema.ts';
import { type LinePricing, pricedLines } from './lines.ts';
import type { Till } from './save.ts';
import type { OrderInput } from './shapes.ts';

// Pricing plans beyond the POS base plans (which the config's prices hold) are the sales API's: the
// hub asks what they give each time it prices an order. Offline it sells at the config's prices.

/** How long pricing an order waits on the sales API before selling at the config's prices. */
const PRICING_WAIT_MS = 5_000;

/** When the hub's order began, for plans whose schedule reads it; none for a new order. */
export const orderStart = async (posId: string, id: string | undefined) => {
  if (!id) return undefined;

  const [order] = await db
    .select({ createdAt: orders.createdAt })
    .from(orders)
    .where(and(eq(orders.posId, posId), eq(orders.id, id)));

  return order?.createdAt;
};

/**
 * What the POS's pricing plans give the cart's items now, by their place in the cart, as the sales
 * API works it out for the buyer and the order's start. Offline or refused: nothing, and why.
 */
export const checkPricing = async (till: Till, input: OrderInput, startedAt?: Date) => {
  const sold = pricedLines(till.config, input).lines.filter((line) => !line.isPackage);

  const body: z.input<typeof PosCheck> = {
    orderCreatedAt: startedAt,
    totalAmount: sold.reduce((sum, line) => sum + Math.round(line.quantity * line.unitPrice), 0),
    customer: input.buyerId
      ? { type: input.buyerType ?? 'customer', id: input.buyerId }
      : undefined,
    items: sold.map((line, index) => ({
      itemId: String(index),
      productId: line.productId,
      quantity: line.quantity,
      price: line.unitPrice,
    })),
  };

  try {
    const { lines } = await callSales(till.token, '/pricing', PosPricing, body, {
      timeoutMs: PRICING_WAIT_MS,
    });

    const byItem = new Map(lines.map((line) => [Number(line.itemId), line]));

    return { pricingOf: (index: number) => byItem.get(index), pricingError: null };
  } catch (error) {
    if (!(error instanceof ORPCError)) throw error;

    return {
      pricingOf: (_index: number): LinePricing | undefined => undefined,
      pricingError: error.message,
    };
  }
};
