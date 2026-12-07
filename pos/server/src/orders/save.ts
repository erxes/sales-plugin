import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import type { ClientConfig } from '@sales/api/pos-client';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { db, type Tx } from '#/db/client.ts';
import { orderItems, orders } from '#/db/schema.ts';
import { logOrder } from '#/logs/write.ts';
import { givePointsBack, paysWithPoints } from '#/loyalty/points.ts';
import { checkStock, stockOf } from '#/remainders/remainders.ts';
import { type CheckedCoupon, checkCoupon, couponDiscount } from './coupon.ts';
import { directDiscountPercent } from './discount.ts';
import { announce } from './events.ts';
import { type Bonus, type Line, pricedLines, type Sale } from './lines.ts';
import { orderStart, type Pricing, priceSale } from './pricing.ts';
import { orderDetail, type OrderDetail } from './queries.ts';
import type { OrderInput, OrderPreview } from './shapes.ts';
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

/** What the sales API said prices the sale: its pricing plans and their free units, and its coupon. */
interface Online {
  pricing: Pricing;
  coupon: CheckedCoupon;
}

/**
 * The cart's lines priced: pricing plans first, then the coupon on what they left, then the
 * cashier's direct discount, checked and spread on what is left.
 */
const priced = (
  till: Till,
  input: OrderInput,
  sale: Pick<Sale, 'items' | 'bonuses'>,
  online: Online,
) =>
  pricedLines(
    till.config,
    { type: input.type, ...sale },
    {
      plans: online.pricing.plans,
      coupon: couponDiscount(online.coupon),
      directOf: (left) => directDiscountPercent(till.config, till.userId, input, left),
    },
  );

/**
 * Asks the sales API what prices the cart, before the save's transaction, which holds the database
 * while it runs: the plans, which sell at the config's prices when it can't be asked, then the
 * coupon on what they left, which refuses. `order` is the one saved before, when it began.
 */
const askOnline = async (
  till: Till,
  input: OrderInput,
  order?: { id: string; createdAt: Date },
): Promise<Online> => {
  const pricing = await priceSale(till, input, order?.createdAt);

  return { pricing, coupon: await checkCoupon(till, input, order?.id, pricing.plans) };
};

/**
 * The cart priced as saving it would, written nowhere. Plans or a coupon the sales API can't be
 * asked about, or refuses, leave the price without them and say so.
 */
export const previewOrder = async (
  till: Till,
  input: OrderInput,
): Promise<z.input<typeof OrderPreview>> => {
  const pricing = await priceSale(till, input, await orderStart(till.posId, input.id));

  const checked = await checkCoupon(till, input, input.id, pricing.plans).then(
    (coupon) => ({ coupon, couponError: null }),
    (error: unknown) => {
      if (error instanceof ORPCError) return { coupon: null, couponError: error.message };

      throw error;
    },
  );

  return {
    ...priced(
      till,
      input,
      { items: input.items, bonuses: pricing.bonuses },
      { pricing, coupon: checked.coupon },
    ),
    ...checked,
    pricingSkipped: pricing.skipped,
  };
};

type ItemStatus = Line['status'];

/**
 * A line as the order had it: its kitchen status, and more of a line the kitchen started as a
 * second, new line, so it cooks only the rest. A line the order didn't have is new.
 */
const kitchenParts = <T extends { id?: string | undefined; quantity: number }>(
  item: T,
  old: { status: ItemStatus; quantity: number } | undefined,
): (T & { status: ItemStatus })[] => {
  if (!old) return [{ ...item, id: undefined, status: 'new' }];

  if (old.status !== 'new' && item.quantity > old.quantity) {
    return [
      { ...item, quantity: old.quantity, status: old.status },
      { ...item, id: undefined, quantity: item.quantity - old.quantity, status: 'new' },
    ];
  }

  return [{ ...item, status: old.status }];
};

/**
 * Free units pricing plans give again, on the lines of that product the order had: what the
 * kitchen started keeps its status, and the rest is new.
 */
const bonusParts = (bonus: Bonus, old: OrderDetail['items']) => {
  const parts: (Bonus & { status: ItemStatus })[] = [];
  let left = bonus.quantity;

  for (const line of old) {
    const quantity = Math.min(line.quantity, left);

    if (quantity > 0) parts.push({ ...bonus, id: line.id, quantity, status: line.status });

    left -= quantity;
  }

  const last = parts.at(-1);

  if (left > 0 && last?.status === 'new') last.quantity += left;
  else if (left > 0) parts.push({ ...bonus, id: undefined, quantity: left, status: 'new' });

  return parts;
};

const editable = (order: OrderDetail) => {
  if (order.paidAt) throw new ORPCError('CONFLICT', { message: 'Төлөгдсөн захиалгыг засахгүй' });

  return order;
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

  const online = await askOnline(till, input);

  const { lines, total } = priced(
    till,
    input,
    { items: input.items, bonuses: online.pricing.bonuses },
    online,
  );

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
      pricingSkipped: online.pricing.skipped,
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
 * The payments an edited order keeps: none once its total changed, as they were for the old one.
 * Points were checked against the buyer's balance, so another buyer pays that part again too.
 */
const keptPayments = (
  before: OrderDetail,
  total: number,
  buyer: Pick<OrderDetail, 'buyerType' | 'buyerId'>,
) => {
  if (total !== before.totalAmount) return { cashAmount: 0, mobileAmount: 0, paidAmounts: [] };

  const sameBuyer = buyer.buyerType === before.buyerType && buyer.buyerId === before.buyerId;

  return {
    cashAmount: before.cashAmount,
    mobileAmount: before.mobileAmount,
    paidAmounts: before.paidAmounts.filter((paid) => sameBuyer || !paysWithPoints(paid)),
  };
};

/**
 * The order again from the till's cart; a line it had keeps its kitchen status, and so does a
 * free unit pricing plans give again. Points payments it drops (another total or buyer) go back.
 */
export const editOrder = async (till: Till, id: string, input: OrderInput) => {
  checkInput(input);

  if (!input.isPre) checkStock(till.config, await stockOf(till.posId), input.items);

  const { createdAt } = editable(await orderDetail(db, till.posId, id));
  const online = await askOnline(till, input, { id, createdAt });

  const saved = await db.transaction(async (tx) => {
    const before = editable(await orderDetail(tx, till.posId, id));

    const kept = new Map(
      before.items.filter((item) => !item.isBonus).map((item) => [item.id, item]),
    );

    const items = input.items.flatMap((item, source) =>
      kitchenParts({ ...item, source }, item.id ? kept.get(item.id) : undefined),
    );

    const bonuses = online.pricing.bonuses.flatMap((bonus) =>
      bonusParts(
        bonus,
        before.items.filter((item) => item.isBonus && item.productId === bonus.productId),
      ),
    );

    const { lines, total } = priced(till, input, { items, bonuses }, online);
    const now = new Date();
    const fields = fieldsOf(input, till.userId);

    await tx
      .update(orders)
      .set({
        ...fields,
        ...keptPayments(before, total, fields),
        totalAmount: total,
        pricingSkipped: online.pricing.skipped,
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
      })
      .where(eq(orders.id, id));

    await writeLines(tx, id, lines, now);

    const after = await orderDetail(tx, till.posId, id);

    await logOrder(tx, { posId: till.posId, userId: till.userId, action: 'update', before, after });

    return { before, after };
  });

  await givePointsBack(till, saved.before, saved.after.paidAmounts);
  announce({ posId: till.posId, orderId: id, kind: 'order' });

  return saved.after;
};
