import { and, eq, sql } from 'drizzle-orm';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { pos, posOrderLines } from '#/db/schema/pos.ts';

// What the buyer paid for delivery: the order's lines of its POS's delivery product
// (`deliveryConfig.productId`), which the till or the web shop adds to a delivery order.

/** The buyer fee of a delivery in minor units; the query joins `pos` on the delivery's POS. */
export const buyerFee = sql<number>`(
  select coalesce(sum(${posOrderLines.amount}), 0)
  from ${posOrderLines}
  where ${and(
    eq(posOrderLines.orderId, papaDeliveries.orderId),
    eq(posOrderLines.productId, sql`${pos.deliveryConfig} ->> 'productId'`),
  )}
)`;
