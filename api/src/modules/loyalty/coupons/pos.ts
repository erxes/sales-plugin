import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { BUYER_TYPES, pos, posOrders } from '#/db/schema/pos.ts';
import { Amount } from '#/db/schema/posPayments.ts';
import { Id, Quantity } from '#/modules/shared.ts';
import {
  checkCoupon,
  checkedOf,
  couponOf,
  couponPercent,
  coveredProducts,
  type Owner,
  redeemCoupon,
} from './check.ts';
import { Code } from './schemas.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';

// The POS client checks a code the cashier types and takes its discount off the order; the
// coupon is redeemed when the order is pushed paid.

type PosRef = { orgId: string; posId: string };

export const PosCouponCheck = z.object({
  code: Code,
  buyerType: z.enum(BUYER_TYPES).nullish(),
  buyerId: Id.nullish(),
  /** The client's id for the order, once it was pushed: the coupon it redeemed passes again. */
  orderId: Id.nullish(),
  lines: z
    .array(z.object({ productId: Id, quantity: Quantity(1_000_000), unitPrice: Amount }))
    .max(500),
});

const ownerOf = (order: {
  buyerType?: (typeof BUYER_TYPES)[number] | null;
  buyerId?: string | null;
}): Owner =>
  order.buyerType && order.buyerId ? { ownerType: order.buyerType, ownerId: order.buyerId } : null;

/** Refuses a POS whose settings don't take coupons. */
const assertAccepts = async (tx: Tx, posId: string) => {
  const [till] = await tx
    .select({ acceptCoupons: pos.acceptCoupons })
    .from(pos)
    .where(eq(pos.id, posId));

  if (!till?.acceptCoupons) {
    throw new ORPCError('BAD_REQUEST', { message: 'This POS does not take coupons' });
  }
};

/**
 * What the code takes off the order: its campaign, and the percent off each product it covers.
 * Refuses a code the order can't use, and a POS that takes no coupons.
 */
export const checkPosCoupon = async (ref: PosRef, input: z.infer<typeof PosCouponCheck>) => {
  const { restrictions, orderId } = await withOrg(ref.orgId, async (tx) => {
    await assertAccepts(tx, ref.posId);

    const [order] = input.orderId
      ? await tx
          .select({ id: posOrders.id })
          .from(posOrders)
          .where(and(eq(posOrders.posId, ref.posId), eq(posOrders.clientId, input.orderId)))
      : [];

    return {
      restrictions: (await couponOf(tx, input.code)).campaign.restrictions,
      orderId: order?.id,
    };
  });

  const covered = await coveredProducts(
    ref.orgId,
    restrictions,
    input.lines.map((line) => line.productId),
  );

  const gross = (lines: typeof input.lines) =>
    lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unitPrice), 0);

  const currency = await orgCurrency(ref.orgId);

  const { coupon, campaign } = await withOrg(ref.orgId, (tx) =>
    checkCoupon(tx, {
      code: input.code,
      owner: ownerOf(input),
      spend: { totalAmount: gross(input.lines), currency },
      target: orderId ? { targetType: 'pos_order', targetId: orderId } : undefined,
    }),
  );

  const percent = couponPercent(
    campaign,
    gross(input.lines.filter((line) => covered.has(line.productId))),
  );

  return {
    ...checkedOf(coupon, campaign),
    discounts: [...covered].map((productId) => ({ productId, discountPercent: percent })),
  };
};

/**
 * An order pushed paid with a coupon redeems it, in the order's transaction: a coupon used up
 * meanwhile refuses the push. Pushing it again uses nothing more.
 */
export const redeemPosCoupon = async (
  tx: Tx,
  ref: PosRef,
  order: {
    couponCode?: string | null;
    buyerType?: (typeof BUYER_TYPES)[number] | null;
    buyerId?: string | null;
  },
  orderId: string,
) => {
  if (!order.couponCode) return;

  await assertAccepts(tx, ref.posId);
  await redeemCoupon(tx, {
    code: order.couponCode,
    owner: ownerOf(order),
    target: { targetType: 'pos_order', targetId: orderId },
  });
};
