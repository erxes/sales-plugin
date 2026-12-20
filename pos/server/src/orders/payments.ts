import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { takeSold } from '#/remainders/remainders.ts';
import { takeStock } from '#/remainders/take.ts';
import { issuesReceipts, queueReceipt, queueReturns, sendWaiting } from '#/ebarimt/issue.ts';
import { cancelWaitingInvoices } from '#/invoices/invoices.ts';
import { db, type Tx } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { logOrder } from '#/logs/write.ts';
import { orderItems, orders, SALE_TYPES } from '#/db/schema.ts';
import { checkPointsPayments, checkPointsReturned, paysWithPoints } from '#/loyalty/points.ts';
import { cancelInErxes, pushOutbox } from '#/sync/push.ts';
import { announce } from './events.ts';
import { orderDetail, type OrderDetail, paidSum } from './queries.ts';
import type { Till } from './save.ts';
import type { ReceiptBuyer } from '#/ebarimt/issue.ts';
import type { AddPayment, CancelInput, ReturnInput, Settle } from './shapes.ts';
import { statusAfter } from './status.ts';

const unpaid = (order: OrderDetail) => {
  if (order.paidAt) throw new ORPCError('CONFLICT', { message: 'Захиалга төлөгдсөн байна' });

  return order;
};

/** The order after `change`, announced to the POS's devices. */
const changed = async (
  till: Till,
  id: string,
  change: (order: OrderDetail) => Promise<unknown>,
) => {
  const order = await orderDetail(db, till.posId, id);

  await change(order);
  announce({ posId: till.posId, orderId: id, kind: 'order' });

  return orderDetail(db, till.posId, id);
};

/** Adds a payment to an unpaid order; together they may not pay more than its total. */
export const addPayment = (till: Till, input: z.infer<typeof AddPayment>) =>
  changed(till, input.id, async (found) => {
    const order = unpaid(found);

    const adding =
      input.cashAmount +
      input.mobileAmount +
      input.paidAmounts.reduce((sum, paid) => sum + paid.amount, 0);

    if (adding <= 0) throw new ORPCError('BAD_REQUEST', { message: 'Төлөх дүнгээ оруулна уу' });

    if (paidSum(order) + adding > order.totalAmount) {
      throw new ORPCError('BAD_REQUEST', { message: 'Төлөх дүн захиалгын дүнгээс их байна' });
    }

    await checkPointsPayments(till, order, input.paidAmounts);

    await db
      .update(orders)
      .set({
        cashAmount: order.cashAmount + input.cashAmount,
        mobileAmount: order.mobileAmount + input.mobileAmount,
        paidAmounts: [...order.paidAmounts, ...input.paidAmounts],
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));
  });

/** Takes the payments off an unpaid order, to pay it another way. */
export const clearPayments = (till: Till, id: string) =>
  changed(till, id, async (found) => {
    unpaid(found);
    await db
      .update(orders)
      .set({ cashAmount: 0, mobileAmount: 0, paidAmounts: [], updatedAt: new Date() })
      .where(eq(orders.id, id));
  });

/**
 * The paid order keeps how eBarimt taxes it now (the POS's `receiptTax`): its receipt, and erxes
 * once it is pushed, take that tax whatever the config says later.
 */
const keepTax = async (tx: Tx, till: Till, order: OrderDetail) => {
  const tax = till.config.receiptTax;

  if (!tax) return;

  const excepted = [...new Set(order.items.map((item) => item.productId))].flatMap((productId) => {
    const exception = tax.products[productId];

    return exception ? [{ productId, exception }] : [];
  });

  await Promise.all(
    excepted.map(({ productId, exception }) =>
      tx
        .update(orderItems)
        .set({ taxInfo: exception })
        .where(and(eq(orderItems.orderId, order.id), eq(orderItems.productId, productId))),
    ),
  );
};

const markPaid = async (
  till: Till,
  order: OrderDetail,
  fields: Partial<typeof orders.$inferInsert>,
  buyer: ReceiptBuyer | null,
) => {
  await takeStock(till, order.id);

  const now = new Date();

  await db.transaction(async (tx) => {
    await takeSold(tx, till.posId, order.items);
    await keepTax(tx, till, order);

    if (buyer && issuesReceipts(till)) await queueReceipt(tx, till, order.id, buyer);

    await tx
      .update(orders)
      .set({
        ...fields,
        taxInfo: till.config.receiptTax?.taxInfo ?? null,
        paidAt: now,
        updatedAt: now,
        syncState: 'pending',
        syncError: null,
        status: statusAfter(
          till.config,
          { button: 'settle', isPre: false, paid: true, hasNewItems: false },
          { status: order.status, isPre: order.isPre, paid: false },
        ),
      })
      .where(eq(orders.id, order.id));
  });
};

/**
 * Closes a sale its payments cover exactly, then issues the eBarimt receipt the buyer asked for and
 * cancels the order's invoices still waiting. A receipt PosAPI refused or never got keeps the sale
 * paid; the cashier sends it again from history.
 */
export const settle = async (till: Till, input: z.infer<typeof Settle>) => {
  const paid = await settleOrder(till, input);

  await sendWaiting(till, input.id);
  await cancelWaitingInvoices(till, input.id);

  // Erxes takes the points once the order arrives: sent now, the next sale can't spend them too.
  if (paid.paidAmounts.some(paysWithPoints)) {
    await pushOutbox(till.posId).catch((error: unknown) => {
      logger.warn({ err: error, orderId: paid.id }, 'the points sale waits for the next push');
    });
  }

  return orderDetail(db, till.posId, paid.id);
};

const settleOrder = (till: Till, input: z.infer<typeof Settle>) =>
  changed(till, input.id, async (found) => {
    const order = unpaid(found);

    if (!SALE_TYPES.includes(order.type)) {
      throw new ORPCError('BAD_REQUEST', { message: 'Зөвхөн борлуулах төрөлтэй захиалгыг төлнө' });
    }

    if (paidSum(order) !== order.totalAmount) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'Төлсөн дүн захиалгын дүнтэй тэнцэхгүй байна',
      });
    }

    if (input.billType === 'company' && !input.registerNumber) {
      throw new ORPCError('BAD_REQUEST', { message: 'Байгууллагын регистрийн дугаар оруулна уу' });
    }

    const company = input.billType === 'company';

    await markPaid(
      till,
      order,
      {
        billType: input.billType,
        registerNumber: company ? (input.registerNumber ?? null) : null,
        companyName: company ? (input.companyName ?? null) : null,
      },
      input.billType === 'inner'
        ? null
        : {
            billType: input.billType,
            registerNumber: input.registerNumber ?? null,
            companyName: input.companyName ?? null,
            consumerNo: input.consumerNo ?? null,
          },
    );
  });

/** Closes a spend, loss or reject order: stock out with nothing paid. */
export const finish = (till: Till, id: string) =>
  changed(till, id, async (found) => {
    const order = unpaid(found);

    if (SALE_TYPES.includes(order.type)) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'Зөвхөн зарлагадах төрөлтэй захиалгыг шууд хаана',
      });
    }

    await markPaid(
      till,
      order,
      { billType: 'inner', cashAmount: 0, mobileAmount: 0, paidAmounts: [] },
      null,
    );
  });

/** Deletes an unpaid order, given the POS's order password when it has one. */
export const cancel = async (till: Till, { id, password }: z.infer<typeof CancelInput>) => {
  const { orderPassword } = till.config.pos;

  if (orderPassword && password !== orderPassword)
    throw new ORPCError('FORBIDDEN', { message: 'Баталгаажуулах нууц үг буруу байна' });

  const before = unpaid(await orderDetail(db, till.posId, id));

  await cancelWaitingInvoices(till, id);
  await db.transaction(async (tx) => {
    await tx.delete(orders).where(and(eq(orders.posId, till.posId), eq(orders.id, id)));
    await logOrder(tx, {
      posId: till.posId,
      userId: till.userId,
      action: 'cancel',
      before,
      after: null,
    });
  });

  announce({ posId: till.posId, orderId: id, kind: 'order' });

  // One erxes has (its till took its stock first) goes there too, giving the stock back.
  if (before.salesId) await cancelInErxes(till, id);

  return { id };
};

/**
 * Returns a paid sale: what goes back to the buyer must be what they paid. An admin's to do, as
 * in the old client: a cashier who could return their own sales could hide what a cash-up counts.
 * Its issued eBarimt receipts are given back at PosAPI once the return is saved.
 */
export const returnOrder = async (till: Till, input: z.infer<typeof ReturnInput>) => {
  const returned = await returnSale(till, input);

  await sendWaiting(till, input.id);

  return orderDetail(db, till.posId, returned.id);
};

const returnSale = (till: Till, input: z.infer<typeof ReturnInput>) =>
  changed(till, input.id, async (order) => {
    if (!till.config.pos.adminIds.includes(till.userId)) {
      throw new ORPCError('FORBIDDEN', { message: 'Захиалгыг зөвхөн админ буцаана' });
    }

    if (!order.paidAt)
      throw new ORPCError('BAD_REQUEST', { message: 'Төлөгдөөгүй захиалгыг цуцална уу' });

    if (order.status === 'return')
      throw new ORPCError('CONFLICT', { message: 'Захиалга буцаагдсан байна' });

    const back = input.cashAmount + input.paidAmounts.reduce((sum, paid) => sum + paid.amount, 0);

    if (back !== paidSum(order)) {
      throw new ORPCError('BAD_REQUEST', { message: 'Буцаах дүн төлсөн дүнтэй тэнцэх ёстой' });
    }

    checkPointsReturned(order, input.paidAmounts);

    await db.transaction(async (tx) => {
      await queueReturns(tx, till, order.id);
      await tx
        .update(orders)
        .set({
          status: 'return',
          returnInfo: {
            cashAmount: input.cashAmount,
            paidAmounts: input.paidAmounts,
            returnedAt: new Date().toISOString(),
            returnedBy: till.userId,
            description: input.description,
          },
          updatedAt: new Date(),
          syncState: 'pending',
          syncError: null,
        })
        .where(eq(orders.id, order.id));

      await logOrder(tx, {
        posId: till.posId,
        userId: till.userId,
        action: 'return',
        before: order,
        after: await orderDetail(tx, till.posId, order.id),
      });
    });
  });

/** Moves an order along in the kitchen; done or redone moves all its lines with it. */
export const changeStatus = (
  till: Till,
  id: string,
  status: 'new' | 'doing' | 'reDoing' | 'done' | 'complete',
) =>
  changed(till, id, async (order) => {
    await db.transaction(async (tx) => {
      await tx
        .update(orders)
        .set({
          status,
          updatedAt: new Date(),
          ...(order.paidAt ? { syncState: 'pending' as const } : {}),
        })
        .where(eq(orders.id, id));

      if (status === 'done' || status === 'reDoing') {
        await tx
          .update(orderItems)
          .set({ status: status === 'done' ? 'done' : 'confirm' })
          .where(eq(orderItems.orderId, id));
      }
    });
  });

/** Orders the kitchen still makes; only these move with their lines. */
const IN_KITCHEN: OrderDetail['status'][] = ['new', 'doing', 'reDoing', 'pending'];

/**
 * The order's status once its lines changed, as the old kitchen screen moved it: started when a
 * line is done, done when every line is. An order out of the kitchen keeps its status.
 */
const statusOfLines = (order: OrderDetail): OrderDetail['status'] => {
  if (!IN_KITCHEN.includes(order.status)) return order.status;

  const lines = order.items.filter((line) => !line.isPackage);
  const done = lines.filter((line) => line.status === 'done').length;

  if (lines.length && done === lines.length) return 'done';

  return done && order.status !== 'doing' ? 'doing' : order.status;
};

/** Moves one line along in the kitchen, and its order with it. */
export const changeItemStatus = async (
  till: Till,
  itemId: string,
  status: 'new' | 'confirm' | 'done',
) => {
  const [item] = await db
    .select({ orderId: orderItems.orderId })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orderItems.id, itemId), eq(orders.posId, till.posId)));

  if (!item) throw new ORPCError('NOT_FOUND', { message: 'Захиалгын мөр олдсонгүй' });

  await db.transaction(async (tx) => {
    await tx.update(orderItems).set({ status }).where(eq(orderItems.id, itemId));

    const order = await orderDetail(tx, till.posId, item.orderId);
    const next = statusOfLines(order);

    if (next !== order.status) {
      await tx
        .update(orders)
        .set({
          status: next,
          updatedAt: new Date(),
          ...(order.paidAt ? { syncState: 'pending' as const } : {}),
        })
        .where(eq(orders.id, order.id));
    }
  });

  announce({ posId: till.posId, orderId: item.orderId, kind: 'item' });

  return orderDetail(db, till.posId, item.orderId);
};
