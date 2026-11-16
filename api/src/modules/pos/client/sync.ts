import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { EVENTS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/core-functions.ts';
import { pos, posCovers, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { type PosReceiptAction, runPosReceipt } from '#/modules/ebarimt/pos-receipts.ts';
import { queuePosErkhet } from '#/modules/erkhet/hooks.ts';
import { sendQuietly } from '#/modules/erkhet/sync.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { convertLeadsQuietly, queueLeadConversion } from '#/modules/leads/convert.ts';
import { paidTotal } from '../schemas.ts';
import { coverEntity, orderEntity } from '../activity.ts';
import type { PosRef } from './config.ts';
import type { ClientOrder, PushCover } from './schemas.ts';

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

const subjectOf = (order: ClientOrder) =>
  order.buyerId && (order.buyerType === 'customer' || order.buyerType === 'company')
    ? { subjectType: order.buyerType, subjectId: order.buyerId }
    : { subjectType: null, subjectId: null };

/** A receipt when the order is first paid and the POS issues them; a return when first returned. */
const receiptAction = async (
  tx: Tx,
  posId: string,
  order: ClientOrder,
  before: { paidAt: Date | null; status: string } | undefined,
): Promise<PosReceiptAction | null> => {
  if (order.status === 'return') return before && before.status !== 'return' ? 'return' : null;

  if (!order.paidAt || before?.paidAt) return null;

  const [settings] = await tx
    .select({ issueEbarimt: pos.issueEbarimt })
    .from(pos)
    .where(eq(pos.id, posId));

  return settings?.issueEbarimt ? 'put' : null;
};

const upsertOrder = async (
  tx: Tx,
  { orgId, posId }: PosRef,
  currency: string,
  order: ClientOrder,
  { lines, total }: Priced,
) => {
  const { id: clientId, lines: _lines, ...fields } = order;

  const [before] = await tx
    .select({ paidAt: posOrders.paidAt, status: posOrders.status })
    .from(posOrders)
    .where(and(eq(posOrders.posId, posId), eq(posOrders.clientId, clientId)))
    .for('update');

  const values = { ...fields, totalAmount: total, currency };

  const [saved] = await tx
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

  await tx.delete(posOrderLines).where(eq(posOrderLines.orderId, saved.id));

  if (lines.length) {
    await tx
      .insert(posOrderLines)
      .values(lines.map((line) => ({ ...line, orgId, orderId: saved.id })));
  }

  const payload = { orderId: saved.id, posId, number: saved.number, totalAmount: total, currency };
  const event = { payload, ...subjectOf(order), ...orderEntity(saved.id) };

  if (!before) {
    await publishEvent(tx, {
      ...event,
      type: EVENTS.posOrderCreated,
      summary: `POS order ${saved.number} taken`,
      dedupeKey: `pos_order.created:${saved.id}`,
    });
  }

  if (order.paidAt && !before?.paidAt) {
    await publishEvent(tx, {
      ...event,
      type: EVENTS.posOrderPaid,
      summary: `POS order ${saved.number} paid`,
      dedupeKey: `pos_order.paid:${saved.id}`,
    });

    if (order.buyerId) await queueLeadConversion(tx, { kind: 'pos_order', id: saved.id });
  }

  if (order.status === 'return' && before?.status !== 'return') {
    // What went back to the buyer; a return refunds through returnInfo.
    const refund = order.returnInfo ? paidTotal({ mobileAmount: 0, ...order.returnInfo }) : 0;

    await publishEvent(tx, {
      ...event,
      payload: { ...payload, refundAmount: refund },
      type: EVENTS.posOrderReturned,
      summary: `POS order ${saved.number} returned`,
      dedupeKey: `pos_order.returned:${saved.id}`,
    });
  }

  const erkhet =
    order.status === 'return' && before && before.status !== 'return'
      ? 'returned'
      : order.paidAt && !before?.paidAt && order.status !== 'return'
        ? 'paid'
        : null;

  return {
    id: saved.id,
    receipt: await receiptAction(tx, posId, order, before),
    erkhetLogId:
      erkhet && (await queuePosErkhet(tx, posId, saved.id, erkhet, order.userId ?? null)),
    paid: Boolean(order.paidAt && !before?.paidAt && order.buyerId),
  };
};

/**
 * Saves the orders a POS client pushed, each in its own transaction, so one
 * bad order doesn't hold back the rest. Pushing an order again replaces it and
 * its lines. Returns each order's outcome in the order sent.
 */
export const saveOrders = async (ref: PosRef, orders: ClientOrder[]) => {
  const currency = await orgCurrency(ref.orgId);

  return Promise.all(
    orders.map(async (order) => {
      const prices = priced(order);

      if ('error' in prices) return { clientId: order.id, error: prices.error };

      const { id, receipt, paid, erkhetLogId } = await withOrg(ref.orgId, (tx) =>
        upsertOrder(tx, ref, currency, order, prices),
      );

      if (receipt) await runPosReceipt(ref.orgId, id, receipt, order.userId ?? null);

      if (erkhetLogId) await sendQuietly(ref.orgId, erkhetLogId);

      if (paid) await convertLeadsQuietly(ref.orgId, { kind: 'pos_order', id });

      return { clientId: order.id, id };
    }),
  );
};

/** Saves a cash-up the POS client confirmed; the office's note is kept. */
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
