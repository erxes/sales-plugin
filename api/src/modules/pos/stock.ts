import type { PluginJobDelivery, StockMoveLine } from '@erxes/core-contract';
import { enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, POS_STOCK_JOB } from '#/core.ts';
import { db, type Tx, withOrg } from '#/db/client.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';

// Core keeps the stock (its decision 63). A POS order is one core stock document, `pos_order` by
// the order's id: its goods out of its branch and department once it is paid, or once its till
// took them before payment (`client/stock.ts`), and nothing once it is returned or cancelled. It
// is sent whole every time, at the database clock's version, after the change commits; a job made
// in the change's transaction sends it again until core answers, so a retry counts once.

export const ORDER_DOC = 'pos_order';

/** The job comes after the direct send and only retries what it missed. */
const RETRY_AFTER_MS = 60_000;

/** Where core keeps the goods: a branch, and a department or none. */
export interface Place {
  branchId: string;
  departmentId: string | null;
}

const Clock = z.object({ version: z.coerce.number().int() });

/** The database clock in microseconds: a later send has a higher version, whichever server sends. */
export const nextVersion = async (runner: Pick<Tx, 'execute'> = db) =>
  Clock.parse(
    (
      await runner.execute(
        sql`select (extract(epoch from clock_timestamp()) * 1000000)::bigint as version`,
      )
    ).rows[0],
  ).version;

/** The quantities going out of the place, as core's lines. */
export const outLines = (place: Place, wanted: Map<string, number>): StockMoveLine[] =>
  [...wanted].flatMap(([productId, quantity]) =>
    quantity
      ? [
          {
            productId,
            branchId: place.branchId,
            ...(place.departmentId ? { departmentId: place.departmentId } : {}),
            count: -quantity,
          },
        ]
      : [],
  );

/** Core's goods among the products, by id: a service moves no stock, nor a product core dropped. */
export const goodsOf = async (orgId: string, productIds: string[]) =>
  new Map(
    [...(await lookupProducts(orgId, productIds))].filter(
      ([, product]) => product.kind === 'goods',
    ),
  );

/** The lines' quantities of goods, added up by product. */
export const sumGoods = (
  lines: { productId: string; quantity: number }[],
  goods: (productId: string) => boolean,
) => {
  const sums = new Map<string, number>();

  for (const line of lines) {
    if (goods(line.productId)) {
      sums.set(line.productId, (sums.get(line.productId) ?? 0) + line.quantity);
    }
  }

  return sums;
};

/** The order as saved, and the lines its document moves now: none unless paid or taken, or once returned. */
const savedOrder = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx
      .select({
        branchId: posOrders.branchId,
        departmentId: posOrders.departmentId,
        status: posOrders.status,
        paidAt: posOrders.paidAt,
        stockMovedAt: posOrders.stockMovedAt,
        createdAt: posOrders.createdAt,
      })
      .from(posOrders)
      .where(eq(posOrders.id, orderId));

    const moves = order && order.status !== 'return' && Boolean(order.paidAt ?? order.stockMovedAt);

    const lines = moves
      ? await tx
          .select({ productId: posOrderLines.productId, quantity: posOrderLines.quantity })
          .from(posOrderLines)
          .where(eq(posOrderLines.orderId, orderId))
      : [];

    return { order, lines };
  });

/**
 * Sends core the order's document as its saved rows make it. An order without a branch keeps no
 * stock in core, and says so in the log. Throws while core can't be reached or refuses.
 */
export const sendOrderStock = async (orgId: string, orderId: string) => {
  const { order, lines } = await savedOrder(orgId, orderId);

  if (order && !order.branchId) {
    logger.warn({ orgId, orderId }, 'POS order has no branch, so core keeps none of its stock');

    return;
  }

  const goods = lines.length
    ? await goodsOf(
        orgId,
        lines.map((line) => line.productId),
      )
    : new Map();

  const place = order?.branchId
    ? { branchId: order.branchId, departmentId: order.departmentId }
    : null;

  await core
    .forOrg(orgId)
    .stockMoves.replace({
      docType: ORDER_DOC,
      docId: orderId,
      version: await nextVersion(),
      date: (order?.paidAt ?? order?.createdAt)?.toISOString(),
      lines: place
        ? outLines(
            place,
            sumGoods(lines, (id) => goods.has(id)),
          )
        : [],
    })
    .catch(passCoreError('stock'));
};

/** In the change's transaction: the job that sends the order's document until core has it. */
export const queueStockJob = async (tx: Tx, orgId: string, orderId: string) =>
  enqueueJob(tx, {
    orgId,
    name: POS_STOCK_JOB,
    payload: { orderId },
    runAt: new Date(Date.now() + RETRY_AFTER_MS),
    dedupeKey: `${orderId}:${String(await nextVersion(tx))}`,
  });

/** In the change's transaction: the order's goods are core's to keep from now on, and its job. */
export const markStockMoved = async (tx: Tx, orgId: string, orderId: string) => {
  await tx
    .update(posOrders)
    .set({ stockMovedAt: sql`coalesce(${posOrders.stockMovedAt}, now())` })
    .where(eq(posOrders.id, orderId));
  await queueStockJob(tx, orgId, orderId);
};

/**
 * After a push changed what the order moves (paid, returned, or edited after its till took its
 * stock): queues its document when its POS keeps stock or core has it already. Returns whether to
 * send it once the push commits.
 */
export const followOrderStock = async (tx: Tx, orgId: string, orderId: string) => {
  const [row] = await tx
    .select({ keeps: pos.saveRemainder, movedAt: posOrders.stockMovedAt })
    .from(posOrders)
    .innerJoin(pos, eq(pos.id, posOrders.posId))
    .where(eq(posOrders.id, orderId));

  if (!row || !(row.keeps || row.movedAt)) return false;

  await markStockMoved(tx, orgId, orderId);

  return true;
};

/** Sends the order's document once its change committed; out of reach, its job sends it. */
export const sendStockQuietly = (orgId: string, orderId: string) =>
  sendOrderStock(orgId, orderId).catch((error: unknown) => {
    logger.warn(
      { err: error, orgId, orderId },
      'POS order stock not in core yet; its job sends it',
    );
  });

const Payload = z.object({ orderId: z.string() });

/** `pos.stock`: sends the order's document again; throws until core takes it, so core retries. */
export const runStockJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    // A malformed job never succeeds; retrying it helps nothing.
    logger.error({ jobId: job.jobId, payload: job.payload }, 'POS stock job payload invalid');

    return;
  }

  await sendOrderStock(job.orgId, payload.data.orderId);
};
