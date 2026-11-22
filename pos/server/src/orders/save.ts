import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import { eq } from 'drizzle-orm';
import { db, type Tx } from '#/db/client.ts';
import { orderItems, orders } from '#/db/schema.ts';
import { logOrder } from '#/logs/write.ts';
import { checkStock, stockOf } from '#/remainders/remainders.ts';
import { type CheckedCoupon, checkCoupon, couponDiscount } from './coupon.ts';
import { directDiscountPercent } from './discount.ts';
import { announce } from './events.ts';
import { type Discounts, type Line, pricedLines } from './lines.ts';
import { checkPricing, orderStart } from './pricing.ts';
import { orderDetail, type OrderDetail } from './queries.ts';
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

/** What the sales API said prices the cart: its plans per cart item, and its coupon. */
interface Online {
  pricingOf: NonNullable<Discounts['pricingOf']>;
  coupon: CheckedCoupon;
}

/** The cart's lines, priced: the plans and the coupon as asked, the cashier's discount checked. */
const priced = (till: Till, input: OrderInput, online: Online) =>
  pricedLines(till.config, input, {
    pricingOf: online.pricingOf,
    coupon: couponDiscount(online.coupon),
    directOf: (soldTotal) => directDiscountPercent(till.config, till.userId, input, soldTotal),
  });

/**
 * Asks the sales API what prices the cart, before any transaction: the plans, which sell at the
 * config's prices when it can't be asked, then the coupon on what they left, which refuses.
 */
const askOnline = async (till: Till, input: OrderInput, orderId?: string): Promise<Online> => {
  const { pricingOf } = await checkPricing(till, input, await orderStart(till.posId, orderId));

  return { pricingOf, coupon: await checkCoupon(till, input, orderId, pricingOf) };
};

/**
 * The cart priced as saving it would, written nowhere. Plans or a coupon the sales API can't be
 * asked about, or refuses, leave the price without them and say why.
 */
export const previewOrder = async (till: Till, input: OrderInput) => {
  const { pricingOf, pricingError } = await checkPricing(
    till,
    input,
    await orderStart(till.posId, input.id),
  );

  const checked = await checkCoupon(till, input, input.id, pricingOf).then(
    (coupon) => ({ coupon, couponError: null }),
    (error: unknown) => {
      if (error instanceof ORPCError) return { coupon: null, couponError: error.message };

      throw error;
    },
  );

  return {
    ...priced(till, input, { pricingOf, coupon: checked.coupon }),
    ...checked,
    pricingError,
  };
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

  const { lines, total } = priced(till, input, await askOnline(till, input));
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

    const after = await orderDetail(tx, till.posId, id);

    await logOrder(tx, {
      posId: till.posId,
      userId: till.userId,
      action: 'create',
      before: null,
      after,
    });

    return after;
  });

  announce({ posId: till.posId, orderId: id, kind: 'order' });

  return saved;
};

/**
 * The cart's items against the order's lines, each with the cart item it came from: a line it had
 * keeps its kitchen status, and more of a line the kitchen started is a second line, so it cooks
 * only the rest.
 */
const splitItems = (before: OrderDetail, items: OrderInput['items']) => {
  const kept = new Map(before.items.map((line) => [line.id, line]));

  return items.flatMap((item, source) => {
    const old = item.id ? kept.get(item.id) : undefined;

    if (!old) return [{ item: { ...item, id: undefined, status: 'new' as const }, source }];

    if (old.status !== 'new' && item.quantity > old.quantity) {
      return [
        { item: { ...item, quantity: old.quantity, status: old.status }, source },
        {
          item: {
            ...item,
            id: undefined,
            quantity: item.quantity - old.quantity,
            status: 'new' as const,
          },
          source,
        },
      ];
    }

    return [{ item: { ...item, status: old.status }, source }];
  });
};

/** The order again from the till's cart; a line it had keeps its kitchen status. */
export const editOrder = async (till: Till, id: string, input: OrderInput) => {
  checkInput(input);

  if (!input.isPre) checkStock(till.config, await stockOf(till.posId), input.items);

  // Online, so before the transaction; a line split below keeps what its cart item was given.
  const online = await askOnline(till, input, id);

  const saved = await db.transaction(async (tx) => {
    const before = await orderDetail(tx, till.posId, id);

    if (before.paidAt) throw new ORPCError('CONFLICT', { message: 'Төлөгдсөн захиалгыг засахгүй' });

    const split = splitItems(before, input.items);
    const items = split.map(({ item }) => item);

    const { lines, total } = priced(
      till,
      { ...input, items },
      { ...online, pricingOf: (index) => online.pricingOf(split[index]?.source ?? -1) },
    );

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

    const after = await orderDetail(tx, till.posId, id);

    await logOrder(tx, { posId: till.posId, userId: till.userId, action: 'update', before, after });

    return after;
  });

  announce({ posId: till.posId, orderId: id, kind: 'order' });

  return saved;
};
