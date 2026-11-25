import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { STORE_STOCK_JOB } from '#/ecommerce-manifest.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { moveStoreStock, storeStockAt } from '#/modules/ecommerce/stock.ts';
import type { PosRef } from './config.ts';
import type { PosRemainders } from './contract.ts';

// A POS with a branch sells from the stock of the eCommerce store at that branch. The till reads
// that stock through `storeRemainders`; `queueStoreMove` moves it for a paid or returned order
// in a job, which retries until eCommerce answers.

/**
 * The store's stock of these products at the POS's branch, in the till's shape: the store is the
 * one place, and a product it doesn't sell is left out, so the till doesn't check it. Null when
 * the POS has no branch, no store has that branch, or eCommerce isn't used here.
 */
export const storeRemainders = async (
  { orgId, posId }: PosRef,
  productIds: string[],
): Promise<z.input<typeof PosRemainders>['remainders'] | null> => {
  const [found] = await withOrg(orgId, (tx) =>
    tx.select({ branchId: pos.branchId }).from(pos).where(eq(pos.id, posId)),
  );

  if (!found?.branchId) return null;

  const answer = await storeStockAt(orgId, found.branchId, productIds);

  if (!answer?.storeId) return null;

  const place = { account: answer.storeId, location: answer.storeName ?? answer.storeId };

  return answer.stock.map(({ productId, stock }) => ({
    productId,
    remainder: stock,
    remainders: [{ ...place, remainder: stock }],
  }));
};

const MoveKind = z.enum(['sold', 'returned']);

const Payload = z.object({ orderId: z.string(), kind: MoveKind });

/**
 * Queues the job that takes a paid order off its branch's store stock, or puts a returned one
 * back. An order without a branch has no store, so nothing is queued. Call it in the order's
 * transaction.
 */
export const queueStoreMove = async (
  tx: Tx,
  orgId: string,
  orderId: string,
  kind: z.infer<typeof MoveKind>,
) => {
  const [order] = await tx
    .select({ branchId: posOrders.branchId })
    .from(posOrders)
    .where(eq(posOrders.id, orderId));

  if (!order?.branchId) return;

  await enqueueJob(tx, {
    orgId,
    name: STORE_STOCK_JOB,
    payload: { orderId, kind },
    dedupeKey: `pos_order:${orderId}:${kind}`,
  });
};

/** The order's branch, its till's name and number, and its products' quantities (no packages). */
const moveOf = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx
      .select({ branchId: posOrders.branchId, number: posOrders.number, posName: pos.name })
      .from(posOrders)
      .innerJoin(pos, eq(pos.id, posOrders.posId))
      .where(eq(posOrders.id, orderId));

    const lines = await tx
      .select({
        productId: posOrderLines.productId,
        quantity: sql<number>`sum(${posOrderLines.quantity})`.mapWith(Number),
      })
      .from(posOrderLines)
      .where(and(eq(posOrderLines.orderId, orderId), eq(posOrderLines.isPackage, false)))
      .groupBy(posOrderLines.productId);

    return order ? { ...order, lines: lines.filter((line) => line.quantity > 0) } : null;
  });

/**
 * `store_stock.move`: sends a paid or returned POS order to eCommerce's stock at its branch. A
 * sale's reference is the order's id, a return's the order's id with `:return`; eCommerce moves
 * each once. Throws while eCommerce is unreachable or failing, so core retries; one it refuses
 * is logged and dropped, since it never passes.
 */
export const runStoreStockJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    // A malformed job never succeeds; retrying it helps nothing.
    logger.error({ jobId: job.jobId, payload: job.payload }, 'store stock job payload invalid');

    return;
  }

  const { orderId, kind } = payload.data;
  const order = await moveOf(job.orgId, orderId);

  if (!order?.branchId || !order.lines.length) return;

  try {
    const moved = await moveStoreStock(job.orgId, {
      branchId: order.branchId,
      kind,
      referenceId: kind === 'sold' ? orderId : `${orderId}:return`,
      referenceLabel: `${order.posName} · ${order.number}`,
      lines: order.lines,
    });

    const short = moved?.lines.filter((line) => line.short > 0) ?? [];

    if (short.length) {
      logger.warn(
        { orgId: job.orgId, orderId, storeId: moved?.storeId, short },
        'the till sold more than the store had',
      );
    }
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'BAD_GATEWAY') {
      logger.error({ err: error, orgId: job.orgId, orderId, kind }, 'eCommerce refused the move');

      return;
    }

    throw error;
  }
};
