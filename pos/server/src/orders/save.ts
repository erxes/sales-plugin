import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import { eq } from 'drizzle-orm';
import { db, type Tx } from '#/db/client.ts';
import { orderItems, orders } from '#/db/schema.ts';
import { checkStock, stockOf } from '#/remainders/remainders.ts';
import { type CheckedCoupon, checkCoupon, couponDiscount } from './coupon.ts';
import { directDiscountPercent } from './discount.ts';
import { announce } from './events.ts';
import { type Line, pricedLines } from './lines.ts';
import { orderDetail } from './queries.ts';
import type { OrderInput } from './shapes.ts';
import { statusAfter } from './status.ts';
import { nextNumber } from './numbers.ts';

export interface Till {
  posId: string;
  /** The POS's token for the sales API. */
  token: string;
  config: ClientConfig;
  userId: string;
}

const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0));

const writeLines = async (tx: Tx, orderId: string, lines: Line[], now: Date) => {
  await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));

  if (lines.length) {
    await tx.insert(orderItems).values(
      lines.map(({ id, ...line }, position) => ({
        ...line,
        id: id ?? randomUUID(),
        orderId,
        position,
        createdAt: now,
      })),
    );
  }
};

const fieldsOf = (input: OrderInput, userId: string) => ({
  type: input.type,
  userId,
  slotCode: input.slotCode ?? null,
  description: input.description ?? null,
  isPre: input.isPre,
  dueAt: input.dueAt ?? null,
  buyerType: input.buyerId ? (input.buyerType ?? 'customer') : null,
  buyerId: input.buyerId ?? null,
  buyerName: input.buyerId ? (input.buyerName ?? null) : null,
  deliveryInfo: input.deliveryInfo ?? null,
  directDiscount: input.directDiscount,
  directIsAmount: input.directIsAmount,
  couponCode: input.couponCode ?? null,
});

/** The cart's lines, priced: the coupon's percents, and the cashier's direct discount checked. */
const priced = (till: Till, input: OrderInput, coupon: CheckedCoupon) =>
  pricedLines(till.config, input, {
    coupon: couponDiscount(coupon),
    directOf: (soldTotal) => directDiscountPercent(till.config, till.userId, input, soldTotal),
  });

/**
 * The cart priced as saving it would, written nowhere. A coupon the sales API refuses, or can't
 * be asked about offline, leaves the price without it and says why.
 */
export const previewOrder = async (till: Till, input: OrderInput) => {
  const checked = await checkCoupon(till, input, input.id).then(
    (coupon) => ({ coupon, couponError: null }),
    (error: unknown) => {
      if (error instanceof ORPCError) return { coupon: null, couponError: error.message };

      throw error;
    },
  );

  return { ...priced(till, input, checked.coupon), ...checked };
};

const checkInput = (input: OrderInput) => {
  if (input.isPre && !(input.dueAt && input.dueAt >= startOfToday())) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'Урьдчилсан захиалгын огноог ирээдүйд сонгоно уу',
    });
  }
};

/** A new order from the till's cart, numbered for the day. */
export const addOrder = async (till: Till, input: OrderInput) => {
  checkInput(input);

  if (!input.isPre) checkStock(till.config, await stockOf(till.posId), input.items);

  const { lines, total } = priced(till, input, await checkCoupon(till, input));
  const now = new Date();
  const id = randomUUID();

  const status = statusAfter(till.config, {
    button: input.buttonType,
    isPre: input.isPre,
    paid: false,
    hasNewItems: true,
  });

  const saved = await db.transaction(async (tx) => {
    await tx.insert(orders).values({
      ...fieldsOf(input, till.userId),
      id,
      posId: till.posId,
      number: await nextNumber(tx, till.posId, till.config.pos, now),
      status,
      totalAmount: total,
      createdAt: now,
      updatedAt: now,
    });

    await writeLines(tx, id, lines, now);

    return orderDetail(tx, till.posId, id);
  });

  announce({ posId: till.posId, orderId: id, kind: 'order' });

  return saved;
};

/** The order again from the till's cart; a line it had keeps its kitchen status. */
export const editOrder = async (till: Till, id: string, input: OrderInput) => {
  checkInput(input);

  if (!input.isPre) checkStock(till.config, await stockOf(till.posId), input.items);

  // Online, so before the transaction: a line split below keeps its product's percent.
  const coupon = await checkCoupon(till, input, id);

  const saved = await db.transaction(async (tx) => {
    const before = await orderDetail(tx, till.posId, id);

    if (before.paidAt) throw new ORPCError('CONFLICT', { message: 'Төлөгдсөн захиалгыг засахгүй' });

    const kept = new Map(before.items.map((item) => [item.id, item]));

    const items = input.items.flatMap((item) => {
      const old = item.id ? kept.get(item.id) : undefined;

      if (!old) return [{ ...item, id: undefined, status: 'new' as const }];

      // More of a line the kitchen started is a second line, so it cooks only the rest.
      if (old.status !== 'new' && item.quantity > old.quantity) {
        return [
          { ...item, quantity: old.quantity, status: old.status },
          {
            ...item,
            id: undefined,
            quantity: item.quantity - old.quantity,
            status: 'new' as const,
          },
        ];
      }

      return [{ ...item, status: old.status }];
    });

    const { lines, total } = priced(till, { ...input, items }, coupon);
    const now = new Date();

    await tx
      .update(orders)
      .set({
        ...fieldsOf(input, till.userId),
        totalAmount: total,
        updatedAt: now,
        status: statusAfter(
          till.config,
          {
            button: input.buttonType,
            isPre: before.isPre,
            paid: false,
            hasNewItems: lines.some((line) => line.status === 'new' && !line.isPackage),
          },
          { status: before.status, isPre: before.isPre, paid: false },
        ),
        // The payments were for the old total; the cashier takes them again.
        cashAmount: total === before.totalAmount ? before.cashAmount : 0,
        mobileAmount: total === before.totalAmount ? before.mobileAmount : 0,
        paidAmounts: total === before.totalAmount ? before.paidAmounts : [],
      })
      .where(eq(orders.id, id));

    await writeLines(tx, id, lines, now);

    return orderDetail(tx, till.posId, id);
  });

  announce({ posId: till.posId, orderId: id, kind: 'order' });

  return saved;
};
