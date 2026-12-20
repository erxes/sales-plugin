import {
  CancelledOrder,
  type ClientOrder,
  PushCoverAnswer,
  PushOrdersAnswer,
} from '@sales/api/pos-client';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { db } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { covers, orderItems, orders, poses, receipts } from '#/db/schema.ts';

type Order = typeof orders.$inferSelect;

type Item = typeof orderItems.$inferSelect;

type Receipt = typeof receipts.$inferSelect;

/** A receipt as sales keeps it: the hub's own bookkeeping stays here. */
const wireReceipt = ({
  posId: _posId,
  orderId: _orderId,
  registerNumber: _registerNumber,
  sentAt: _sentAt,
  createdBy: _createdBy,
  createdAt: _createdAt,
  updatedAt: _updatedAt,
  ...receipt
}: Receipt) => receipt;

const BATCH = 50;

/** The order as `/pos-client/orders` takes it, with the receipts the hub issued for it. */
const wireOrder = (
  order: Order,
  items: Item[],
  issued: Receipt[],
): z.input<typeof ClientOrder> => ({
  id: order.id,
  number: order.number,
  status: order.status,
  type: order.type,
  origin: 'pos',
  description: order.description,
  userId: order.userId,
  buyerType: order.buyerType,
  buyerId: order.buyerId,
  slotCode: order.slotCode,
  isPre: order.isPre,
  createdAt: order.createdAt,
  paidAt: order.paidAt,
  dueAt: order.dueAt,
  cashAmount: order.cashAmount,
  mobileAmount: order.mobileAmount,
  paidAmounts: order.paidAmounts,
  deliveryInfo: order.deliveryInfo,
  returnInfo: order.returnInfo,
  taxInfo: order.taxInfo,
  // An inner receipt is the hub's own; sales decides from the buyer.
  billTo:
    order.billType === 'company' && order.registerNumber
      ? { type: 'company', regNo: order.registerNumber }
      : order.billType === 'person'
        ? { type: 'person' }
        : null,
  couponCode: order.couponCode,
  lines: items.map((item) => ({
    productId: item.productId,
    name: item.name,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    discountPercent: item.discountPercent,
    discount: item.discount,
    isPackage: item.isPackage,
    isTake: item.isTake,
    description: item.description,
    taxInfo: item.taxInfo,
  })),
  // Always sent: the hub issues its orders' receipts, so sales sends none of its own.
  receipts: issued.map(wireReceipt),
});

/** Sends the orders to sales; each is marked synced, or refused with why. Answers the outcomes. */
const sendOrders = async (token: string, waiting: Order[]) => {
  if (!waiting.length) return [];

  const items = await db
    .select()
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        waiting.map((order) => order.id),
      ),
    )
    .orderBy(asc(orderItems.position));

  const issued = await db
    .select()
    .from(receipts)
    .where(
      inArray(
        receipts.orderId,
        waiting.map((order) => order.id),
      ),
    )
    .orderBy(asc(receipts.createdAt));

  const answer = await callSales(token, '/orders', PushOrdersAnswer, {
    orders: waiting.map((order) =>
      wireOrder(
        order,
        items.filter((item) => item.orderId === order.id),
        issued.filter((receipt) => receipt.orderId === order.id),
      ),
    ),
  });

  // One changed again while it was on its way stays pending for the next push.
  await Promise.all(
    answer.orders.map((outcome) => {
      const sent = waiting.find((order) => order.id === outcome.clientId);

      return db
        .update(orders)
        .set(
          outcome.error
            ? { syncState: 'refused', syncError: outcome.error }
            : {
                syncState: 'synced',
                syncError: null,
                syncedAt: new Date(),
                salesId: outcome.id ?? null,
              },
        )
        .where(
          and(
            eq(orders.id, outcome.clientId),
            eq(orders.updatedAt, sent?.updatedAt ?? new Date(0)),
          ),
        );
    }),
  );

  return answer.orders;
};

/** Sends a POS's waiting orders to sales; answers how many it sent. */
const pushOrders = async (posId: string, token: string) => {
  const waiting = await db
    .select()
    .from(orders)
    .where(and(eq(orders.posId, posId), eq(orders.syncState, 'pending')))
    .orderBy(asc(orders.paidAt))
    .limit(BATCH);

  await sendOrders(token, waiting);

  return waiting.length;
};

/** Sends one order to sales now, paid or not; answers why sales refused it, or null. */
export const pushOrder = async (posId: string, token: string, orderId: string) => {
  const order = await db
    .select()
    .from(orders)
    .where(and(eq(orders.posId, posId), eq(orders.id, orderId)));

  const [outcome] = await sendOrders(token, order);

  return outcome?.error ?? null;
};

/** An unpaid order the till cancelled goes in erxes too; out of reach, erxes keeps it. */
export const cancelInErxes = async (till: { token: string; userId: string }, orderId: string) => {
  await callSales(till.token, '/orders/cancel', CancelledOrder, {
    id: orderId,
    userId: till.userId,
  }).catch((error: unknown) => {
    logger.warn({ err: error, orderId }, 'erxes still has the cancelled order');
  });
};

const pushCovers = async (posId: string, token: string) => {
  const waiting = await db
    .select()
    .from(covers)
    .where(and(eq(covers.posId, posId), eq(covers.syncState, 'pending')));

  await Promise.all(
    waiting.map((cover) =>
      callSales(token, '/covers', PushCoverAnswer, {
        id: cover.id,
        status: cover.status,
        beginAt: cover.beginAt,
        endAt: cover.endAt,
        description: cover.description,
        userId: cover.userId,
        details: cover.details,
      }).then(
        () =>
          db
            .update(covers)
            .set({ syncState: 'synced', syncError: null })
            .where(eq(covers.id, cover.id)),
        async (error: unknown) => {
          // Out of reach: it waits for the next push.
          if (!(error instanceof ORPCError) || error.code === 'SERVICE_UNAVAILABLE') throw error;

          await db
            .update(covers)
            .set({ syncState: 'refused', syncError: error.message })
            .where(eq(covers.id, cover.id));
        },
      ),
    ),
  );
};

/** Pushes batches until one isn't full. */
const pushAllOrders = async (posId: string, token: string): Promise<void> => {
  if ((await pushOrders(posId, token)) === BATCH) await pushAllOrders(posId, token);
};

/** Pushes every POS's outbox. */
export const pushOutbox = async (posId?: string) => {
  const targets = await db
    .select({ id: poses.id, token: poses.token })
    .from(poses)
    .where(posId ? eq(poses.id, posId) : undefined);

  await Promise.all(
    targets.map(async (pos) => {
      await pushAllOrders(pos.id, pos.token);
      await pushCovers(pos.id, pos.token);
    }),
  );
};
