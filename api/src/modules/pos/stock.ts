import type { PluginJobDelivery, StockMoveLine } from '@erxes/core-contract';
import { enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, POS_STOCK_JOB } from '#/core.ts';
import { db, type Tx, withOrg } from '#/db/client.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { countsInErkhet } from '#/modules/erkhet/config.ts';
import { lineAt, type Place, waitsForPlace } from './places.ts';
import { keepShortfalls } from './shortfalls.ts';

// Core keeps the stock (its decision 63). A POS order is one core stock document, `pos_order` by
// the order's id: its goods out of its branch and department once it is paid, or once its till
// took them before payment (`client/stock.ts`), and nothing once it is returned or cancelled. It
// is sent whole every time, at the database clock's version, after the change commits; a job made
// in the change's transaction sends it again until core answers, so a retry counts once.

export const ORDER_DOC = 'pos_order';

/** The job comes after the direct send and only retries what it missed. */
const RETRY_AFTER_MS = 60_000;

/**
 * How long a send someone waits on gives core: a till's customer is holding the goods (core's
 * `stock` skill). Past it the till goes on and the order's job sends the document.
 */
export const BRIEF_WAIT_MS = 1500;

/** The call options of a send: a short deadline when someone waits on it. */
export const briefly = (brief: boolean) =>
  brief ? { signal: AbortSignal.timeout(BRIEF_WAIT_MS) } : {};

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
            ...lineAt(place),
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

/**
 * A count as core keeps it, to 6 decimal places: 0.1 + 0.2 kg is 0.3, not 0.30000000000000004.
 */
export const exact = (count: number) => Math.round(count * 1_000_000) / 1_000_000;

/** The lines' quantities of goods, added up by product, in the product's base unit. */
export const sumGoods = (
  lines: { productId: string; quantity: number }[],
  goods: (productId: string) => boolean,
) => {
  const sums = new Map<string, number>();

  for (const line of lines) {
    if (goods(line.productId)) {
      sums.set(line.productId, exact((sums.get(line.productId) ?? 0) + line.quantity));
    }
  }

  return sums;
};

/**
 * The order as saved: the place its goods moved at, and the lines its document moves now, none
 * until its goods went to core (paid or taken) or once it is returned or gone.
 */
const savedOrder = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx
      .select({
        branchId: posOrders.stockBranchId,
        departmentId: posOrders.stockDepartmentId,
        posId: posOrders.posId,
        status: posOrders.status,
        paidAt: posOrders.paidAt,
        stockMovedAt: posOrders.stockMovedAt,
        createdAt: posOrders.createdAt,
      })
      .from(posOrders)
      .where(eq(posOrders.id, orderId));

    const moves = order?.stockMovedAt && order.status !== 'return';

    const lines = moves
      ? await tx
          .select({
            productId: posOrderLines.productId,
            name: posOrderLines.name,
            quantity: posOrderLines.quantity,
          })
          .from(posOrderLines)
          .where(eq(posOrderLines.orderId, orderId))
      : [];

    return { order, lines };
  });

/** Core's refusals of a document as saved: no retry changes them. */
const FINAL_REFUSALS = new Set([
  'EMPTY_STOCK_PLACE',
  'INVALID_STOCK_PLACE',
  'INVALID_PRODUCT',
  'INVALID_REFERENCE',
  'UNIT_HOLDS_STOCK',
  'SERIAL_IN_STOCK',
  'SERIAL_NUMBER_REQUIRED',
  'STOCK_KEPT_BY_ACCOUNTING',
]);

/** The code of core's refusal when no retry changes it; null otherwise. */
export const finalCode = (error: unknown) =>
  error instanceof ORPCError && FINAL_REFUSALS.has(String(error.code)) ? String(error.code) : null;

/**
 * Sends core the order's document as its saved rows make it, at the place its goods moved at,
 * without `requireStock`: core takes stock below 0 for a till that sold while core was out of
 * reach, and the POS's managers see what each product is short (`shortfalls.ts`). `brief` gives
 * core a short while, for a send someone waits on. Throws while core can't be reached, so its
 * job tries again; a refusal no retry changes is logged once with the document instead.
 */
export const sendOrderStock = async (orgId: string, orderId: string, { brief = false } = {}) => {
  // The version before the read: a send that read older rows always carries a lower version than
  // one that read newer rows, so core never takes old lines over new ones (`stale`).
  const version = await nextVersion();
  const { order, lines } = await savedOrder(orgId, orderId);

  const goods = lines.length
    ? await goodsOf(
        orgId,
        lines.map((line) => line.productId),
      )
    : new Map();

  const place: Place = {
    branchId: order?.branchId ?? null,
    departmentId: order?.departmentId ?? null,
  };

  const moved = outLines(
    place,
    sumGoods(lines, (id) => goods.has(id)),
  );

  try {
    const answer = await core.forOrg(orgId).stockMoves.replace(
      {
        docType: ORDER_DOC,
        docId: orderId,
        version,
        date: (order?.paidAt ?? order?.createdAt)?.toISOString(),
        lines: moved,
      },
      briefly(brief),
    );

    if (order && answer.result === 'applied') {
      await keepShortfalls(orgId, { orderId, posId: order.posId, lines }, answer.data);
    }
  } catch (error) {
    const code = finalCode(error);

    if (!code) return passCoreError('stock')(error);

    logger.error(
      { err: error, orgId, orderId, docType: ORDER_DOC, version, place, lines: moved, code },
      'core refused the POS order’s stock document; no retry changes it',
    );
  }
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

/**
 * In the change's transaction: the order's goods are core's to keep from now on, at `place`, and
 * its job. An order whose goods moved already keeps the place they moved at.
 */
export const markStockMoved = async (tx: Tx, orgId: string, orderId: string, place: Place) => {
  await tx
    .update(posOrders)
    .set({
      stockMovedAt: sql`now()`,
      stockBranchId: place.branchId,
      stockDepartmentId: place.departmentId,
    })
    .where(and(eq(posOrders.id, orderId), isNull(posOrders.stockMovedAt)));
  await queueStockJob(tx, orgId, orderId);
};

/**
 * After a push changed what the order moves (paid, returned, or edited after its till took its
 * stock): queues its document when core has it already, or its POS keeps stock at a place. A POS
 * whose stock Erkhet counts keeps none in core, so the sale counts once; a POS waiting for its
 * place keeps none either, and the log says so. Returns whether to send it once the push commits.
 */
export const followOrderStock = async (tx: Tx, orgId: string, orderId: string) => {
  const [row] = await tx
    .select({
      posId: pos.id,
      keeps: pos.saveRemainder,
      waits: waitsForPlace,
      branchId: pos.branchId,
      departmentId: pos.departmentId,
      movedAt: posOrders.stockMovedAt,
    })
    .from(posOrders)
    .innerJoin(pos, eq(pos.id, posOrders.posId))
    .where(eq(posOrders.id, orderId));

  if (!row || !(row.keeps || row.movedAt)) return false;

  if (!row.movedAt && (await countsInErkhet(tx, row.posId))) return false;

  if (!row.movedAt && row.waits) {
    logger.warn(
      { orgId, posId: row.posId, orderId },
      'POS waits for its stock place, so core keeps none of the order’s goods',
    );

    return false;
  }

  await markStockMoved(tx, orgId, orderId, {
    branchId: row.branchId,
    departmentId: row.departmentId,
  });

  return true;
};

/**
 * Sends the order's document once its change committed, giving core a short while: the till
 * waits on it. Out of reach or slow, its job sends it.
 */
export const sendStockQuietly = (orgId: string, orderId: string) =>
  sendOrderStock(orgId, orderId, { brief: true }).catch((error: unknown) => {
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
