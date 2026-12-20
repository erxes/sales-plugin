import { ORPCError } from '@orpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { EVENTS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/core-functions.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { posCoverReopenings, posCovers } from '#/db/schema/posCovers.ts';
import { keptContactId } from '#/modules/contacts/kept.ts';
import { recordQuietly } from '#/modules/ebarimt/register.ts';
import { sendQuietly } from '#/modules/erkhet/sync.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { convertLeadsQuietly } from '#/modules/leads/convert.ts';
import { logger } from '#/logger.ts';
import { redeemPosCoupon } from '#/modules/loyalty/coupons/pos.ts';
import { paidTotal } from '../schemas.ts';
import { coverEntity } from '../activity.ts';
import { orderEffects, subjectOf } from './effects.ts';
import { AFTER_PAID, paidChange } from './paid.ts';
import type { PosRef } from './config.ts';
import { makeOrderDealsQuietly } from './deals.ts';
import { saveTillReceipts } from './receipts.ts';
import { followOrderStock, queueStockJob, sendStockQuietly } from '../stock.ts';
import type { CancelOrder, ClientOrder, PushCover, ReopenedAck } from './schemas.ts';
import { pickedCoverage, releaseOrderVouchers, syncOrderVouchers } from './vouchers.ts';

/** The order's lines priced, or why they can't be. */
const priced = (order: ClientOrder) => {
  const lines = order.lines.map((line, index) => {
    const gross = Math.round(line.quantity * line.unitPrice);

    return { ...line, amount: gross - line.discount, order: index };
  });

  const total = lines.reduce((sum, line) => sum + line.amount, 0);

  if (lines.some((line) => line.amount < 0)) {
    return { error: 'A line is discounted below zero' } as const;
  }

  // A paid sale's payments must cover it exactly; a return refunds through returnInfo.
  if (order.paidAt && order.status !== 'return' && paidTotal(order) !== total) {
    return { error: `The payments add up to ${paidTotal(order)}, not the total ${total}` } as const;
  }

  return { lines, total } as const;
};

type Priced = Extract<ReturnType<typeof priced>, { total: number }>;

/** One push of an order at a time: the next reads what the last one saved. */
const lockOrder = (tx: Tx, posId: string, clientId: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`sales.pos_order:${posId}:${clientId}`}, 0))`,
  );

/** The order's row with the push applied: all of it while unpaid, only `AFTER_PAID` once paid. */
const writeOrder = async (
  tx: Tx,
  { orgId, posId }: PosRef,
  values: Omit<ClientOrder, 'id' | 'lines' | 'receipts'> & {
    totalAmount: number;
    currency: string;
  },
  clientId: string,
  paid: boolean,
) => {
  const [saved] = paid
    ? await tx
        .update(posOrders)
        .set(
          Object.fromEntries(
            AFTER_PAID.flatMap((field) =>
              values[field] === undefined ? [] : [[field, values[field]]],
            ),
          ),
        )
        .where(and(eq(posOrders.posId, posId), eq(posOrders.clientId, clientId)))
        .returning({ id: posOrders.id, number: posOrders.number })
    : await tx
        .insert(posOrders)
        // A new order takes its POS's branch and department; an update keeps the ones it came with.
        .values({
          ...values,
          orgId,
          posId,
          clientId,
          branchId: sql`(select ${pos.branchId} from ${pos} where ${pos.id} = ${posId})`,
          departmentId: sql`(select ${pos.departmentId} from ${pos} where ${pos.id} = ${posId})`,
        })
        .onConflictDoUpdate({
          target: [posOrders.orgId, posOrders.posId, posOrders.clientId],
          set: values,
        })
        .returning({ id: posOrders.id, number: posOrders.number });

  if (!saved) throw new Error(`POS order ${clientId} was not saved`);

  return saved;
};

/** The pushed order, naming the kept buyer when core merged the till's one away since. */
const withKeptBuyer = async (tx: Tx, order: ClientOrder) => ({
  ...order,
  buyerId:
    order.buyerType && order.buyerId
      ? await keptContactId(tx, order.buyerType, order.buyerId)
      : order.buyerId,
});

/** Saves the pushed order, or says why it can't change; queues what follows from it. */
const upsertOrder = async (
  tx: Tx,
  ref: PosRef,
  currency: string,
  pushed: ClientOrder,
  { prices, covered }: { prices: Priced; covered: Set<string> | null },
) => {
  const order = await withKeptBuyer(tx, pushed);

  const {
    id: clientId,
    lines: _lines,
    couponCode: _couponCode,
    voucherId: _voucherId,
    receipts,
    ...fields
  } = order;

  await lockOrder(tx, ref.posId, clientId);

  const [before] = await tx
    .select()
    .from(posOrders)
    .where(and(eq(posOrders.posId, ref.posId), eq(posOrders.clientId, clientId)));

  const refused = before?.paidAt ? await paidChange(tx, before, order, prices) : null;

  if (refused) return { error: refused } as const;

  const paid = Boolean(before?.paidAt);

  const saved = await writeOrder(
    tx,
    ref,
    { ...fields, totalAmount: prices.total, currency },
    clientId,
    paid,
  );

  if (order.paidAt && !paid && order.status !== 'return') {
    await redeemPosCoupon(tx, ref, order, saved.id);
  }

  await syncOrderVouchers(tx, ref, {
    order,
    orderId: saved.id,
    wasPaid: paid,
    lines: prices.lines,
    currency,
    covered,
  });

  // A paid order's lines are the ones it was paid with.
  if (!paid) {
    await tx.delete(posOrderLines).where(eq(posOrderLines.orderId, saved.id));

    if (prices.lines.length) {
      await tx
        .insert(posOrderLines)
        .values(prices.lines.map((line) => ({ ...line, orgId: ref.orgId, orderId: saved.id })));
    }
  }

  // Paid or returned now, or changed after its till took its stock: core's document follows.
  const movesStock =
    (Boolean(order.paidAt) && !paid) ||
    (order.status === 'return' && before?.status !== 'return') ||
    (!paid && Boolean(before?.stockMovedAt));

  const stock = movesStock && (await followOrderStock(tx, ref.orgId, saved.id));

  const unrecorded = await saveTillReceipts(
    tx,
    ref,
    { ...saved, userId: order.userId ?? null, subject: subjectOf(order) },
    receipts,
  );

  return {
    id: saved.id,
    unrecorded,
    stock,
    ...(await orderEffects(
      tx,
      ref,
      // A paid order keeps the total it was paid with.
      {
        id: saved.id,
        number: saved.number,
        totalAmount: paid && before ? before.totalAmount : prices.total,
        currency,
      },
      order,
      before,
    )),
  };
};

/**
 * One order: saved in its own transaction, then its till's receipts recorded in core's register,
 * Erkhet and leads sent, and the deals it is due made (`deals.ts`).
 */
const saveOrder = async (ref: PosRef, currency: string, order: ClientOrder) => {
  const prices = priced(order);

  if ('error' in prices) return { clientId: order.id, error: prices.error };

  try {
    const covered = await pickedCoverage(ref, order);

    const saved = await withOrg(ref.orgId, (tx) =>
      upsertOrder(tx, ref, currency, order, { prices, covered }),
    );

    if ('error' in saved) return { clientId: order.id, error: saved.error };

    await recordQuietly(ref.orgId, saved.unrecorded);

    if (saved.erkhetLogId) await sendQuietly(ref.orgId, saved.erkhetLogId);

    if (saved.stock) await sendStockQuietly(ref.orgId, saved.id);

    if (saved.converts) await convertLeadsQuietly(ref.orgId, { kind: 'pos_order', id: saved.id });

    await makeOrderDealsQuietly(ref, saved.id);

    return { clientId: order.id, id: saved.id };
  } catch (error) {
    // A coupon used up, a voucher taken, or a POS that takes neither: the till says why.
    if (error instanceof ORPCError && error.status < 500) {
      return { clientId: order.id, error: error.message };
    }

    logger.error(
      { err: error, orgId: ref.orgId, posId: ref.posId, clientId: order.id },
      'POS order not saved',
    );

    return { clientId: order.id, error: 'The order was not saved: push it again' };
  }
};

/**
 * Saves the orders a POS client pushed, each in its own transaction, so one
 * bad order doesn't hold back the rest. Pushing an unpaid order again replaces it and its lines;
 * a paid one only moves along (`paid.ts`). Returns each order's outcome in the order sent.
 */
export const saveOrders = async (ref: PosRef, orders: ClientOrder[]) => {
  const currency = await orgCurrency(ref.orgId);

  return Promise.all(orders.map((order) => saveOrder(ref, currency, order)));
};

/**
 * Deletes an order the till cancelled before it was paid, and lets go of the vouchers it held and
 * the stock its till took. One never pushed, or cancelled already, leaves nothing to do; a paid
 * one is returned instead.
 */
export const cancelOrder = async (
  ref: PosRef,
  { id: clientId, userId }: z.infer<typeof CancelOrder>,
) => {
  const taken = await withOrg(ref.orgId, async (tx) => {
    await lockOrder(tx, ref.posId, clientId);

    const [order] = await tx
      .select({
        id: posOrders.id,
        number: posOrders.number,
        paidAt: posOrders.paidAt,
        stockMovedAt: posOrders.stockMovedAt,
      })
      .from(posOrders)
      .where(and(eq(posOrders.posId, ref.posId), eq(posOrders.clientId, clientId)));

    if (!order) return null;

    if (order.paidAt) {
      throw new ORPCError('CONFLICT', {
        message: `Order ${order.number} is paid: return it instead`,
      });
    }

    await releaseOrderVouchers(tx, ref, order.id, userId);

    // Core gives back what its till took: the order gone, its document has no lines.
    if (order.stockMovedAt) await queueStockJob(tx, ref.orgId, order.id);

    await tx.delete(posOrders).where(eq(posOrders.id, order.id));

    return order.stockMovedAt ? order.id : null;
  });

  if (taken) await sendStockQuietly(ref.orgId, taken);

  return { clientId };
};

/**
 * Saves a cash-up the POS client confirmed; the office's note is kept. One the office had sent
 * back is here again, corrected: it stops being sent back.
 */
export const saveCover = async (
  { orgId, posId }: PosRef,
  { id: clientId, ...fields }: z.infer<typeof PushCover>,
) =>
  withOrg(orgId, async (tx) => {
    const [before] = await tx
      .select({ status: posCovers.status })
      .from(posCovers)
      .where(and(eq(posCovers.posId, posId), eq(posCovers.clientId, clientId)))
      .for('update');

    const [saved] = await tx
      .insert(posCovers)
      .values({ ...fields, orgId, posId, clientId })
      .onConflictDoUpdate({
        target: [posCovers.orgId, posCovers.posId, posCovers.clientId],
        set: fields,
      })
      .returning({ id: posCovers.id });

    if (!saved) throw new Error(`Cash-up ${clientId} was not saved`);

    await tx
      .delete(posCoverReopenings)
      .where(and(eq(posCoverReopenings.posId, posId), eq(posCoverReopenings.clientId, clientId)));

    const event = {
      ...coverEntity(saved.id),
      payload: {
        coverId: saved.id,
        posId,
        status: fields.status,
        userId: fields.userId ?? null,
        beginAt: fields.beginAt ?? null,
        endAt: fields.endAt ?? null,
      },
    };

    if (!before) {
      await publishEvent(tx, {
        ...event,
        type: EVENTS.posCoverCreated,
        summary: 'Cash-up sent',
        dedupeKey: `pos_cover.created:${saved.id}`,
      });
    }

    if (fields.status === 'confirm' && before?.status !== 'confirm') {
      await publishEvent(tx, {
        ...event,
        type: EVENTS.posCoverClosed,
        summary: 'Cash-up confirmed',
        dedupeKey: `pos_cover.closed:${saved.id}`,
      });
    }

    return saved;
  });

/** The cash-ups the office deleted and sent back to this POS, by the hub's own ids. */
export const reopenedCovers = ({ orgId, posId }: PosRef) =>
  withOrg(orgId, async (tx) => {
    const sentBack = await tx
      .select({ clientId: posCoverReopenings.clientId })
      .from(posCoverReopenings)
      .where(eq(posCoverReopenings.posId, posId));

    return { ids: sentBack.map((one) => one.clientId) };
  });

/** The hub opened these again, or no longer has them: they stop being sent back. */
export const settleReopened = ({ orgId, posId }: PosRef, { ids }: z.infer<typeof ReopenedAck>) =>
  withOrg(orgId, async (tx) => {
    if (ids.length) {
      await tx
        .delete(posCoverReopenings)
        .where(and(eq(posCoverReopenings.posId, posId), inArray(posCoverReopenings.clientId, ids)));
    }

    return { ok: true };
  });
