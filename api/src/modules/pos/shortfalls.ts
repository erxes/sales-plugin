import type { ProductInventory } from '@erxes/core-contract';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { posStockShortfalls } from '#/db/schema/posShortfalls.ts';
import { reads, writes } from '#/orpc.ts';
import { columnsOf, found, Id } from '#/modules/shared.ts';

// A till that sold while core was out of reach sends its order's document later, without
// `requireStock`, and core takes the goods below 0. Sales has no notifications scope, so the
// shortfall is kept here and shown on the POS's orders page until one of its managers dismisses
// it. The sale stands.

/** At most this many shortfalls of a POS show at once, newest first. */
const SHOWN = 50;

/**
 * Keeps what core's answer to an order's document shows below 0 where the order takes goods:
 * once per order and product, however often the document is sent again.
 */
export const keepShortfalls = async (
  orgId: string,
  order: { orderId: string; posId: string; lines: { productId: string; name: string }[] },
  balances: ProductInventory[],
) => {
  const names = new Map(order.lines.map((line) => [line.productId, line.name]));

  const rows = balances.flatMap(({ productId, branchId, departmentId, remainder }) => {
    const name = names.get(productId);
    const short = -(remainder ?? 0);

    return name !== undefined && short > 0
      ? [
          {
            orgId,
            posId: order.posId,
            orderId: order.orderId,
            productId,
            name,
            branchId,
            departmentId,
            short,
          },
        ]
      : [];
  });

  if (!rows.length) return;

  await withOrg(orgId, (tx) => tx.insert(posStockShortfalls).values(rows).onConflictDoNothing());
};

const columns = columnsOf(posStockShortfalls);

export const PosStockShortfall = createSelectSchema(posStockShortfalls)
  .omit({ orgId: true })
  .extend({ orderNumber: z.string() });

const list = reads(permission('pos.view'))
  .route({
    method: 'GET',
    summary:
      'List the goods a POS’s orders left below zero in erxes stock, not yet dismissed, newest first',
  })
  .input(z.object({ posId: Id }))
  .output(z.array(PosStockShortfall))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({ ...columns, orderNumber: posOrders.number })
      .from(posStockShortfalls)
      .innerJoin(posOrders, eq(posOrders.id, posStockShortfalls.orderId))
      .where(and(eq(posStockShortfalls.posId, input.posId), isNull(posStockShortfalls.dismissedAt)))
      .orderBy(desc(posStockShortfalls.createdAt), desc(posStockShortfalls.id))
      .limit(SHOWN),
  );

const dismiss = writes(permission('pos.manage'))
  .route({ summary: 'Dismiss a stock shortfall once its goods are counted or received' })
  .input(z.object({ id: Id }))
  .output(createSelectSchema(posStockShortfalls).omit({ orgId: true }))
  .handler(async ({ input, context: { tx, member } }) =>
    found('shortfall')(
      await tx
        .update(posStockShortfalls)
        .set({ dismissedAt: sql`now()`, dismissedBy: member.userId })
        .where(and(eq(posStockShortfalls.id, input.id), isNull(posStockShortfalls.dismissedAt)))
        .returning(columns),
    ),
  );

export const posStockShortfallProcedures = { list, dismiss };
