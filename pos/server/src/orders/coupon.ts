import { type PosCouponCheck, PosCouponChecked } from '@sales/api/pos-client';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { type Discounts, pricedLines } from './lines.ts';
import type { Till } from './save.ts';
import type { OrderInput } from './shapes.ts';

// Coupons are the sales API's: the hub asks it what a code gives each time it prices an order with
// one, so a coupon needs the internet. A paid order redeems it when pushed.

/** How long checking a coupon waits on the sales API. */
const COUPON_WAIT_MS = 5_000;

/**
 * What the order's coupon gives now, for its sold lines at what the pricing plans left of them;
 * none without a code. `orderId` is the order the hub already has, so a coupon it redeemed passes
 * again.
 */
export const checkCoupon = async (
  till: Till,
  input: OrderInput,
  orderId: string | undefined,
  plans: Discounts['plans'],
) => {
  if (!input.couponCode) return null;

  const sale = { type: input.type, items: input.items, bonuses: [] };
  const sold = pricedLines(till.config, sale, { plans }).lines.filter((line) => !line.isPackage);

  const body: z.input<typeof PosCouponCheck> = {
    code: input.couponCode,
    buyerType: input.buyerId ? (input.buyerType ?? 'customer') : null,
    buyerId: input.buyerId ?? null,
    orderId: orderId ?? null,
    lines: sold.map(({ productId, quantity, unitPrice, discountPercent }) => ({
      productId,
      quantity,
      unitPrice: Math.round((unitPrice * (100 - discountPercent)) / 100),
    })),
  };

  return callSales(till.token, '/coupons/check', PosCouponChecked, body, {
    timeoutMs: COUPON_WAIT_MS,
  });
};

export type CheckedCoupon = Awaited<ReturnType<typeof checkCoupon>>;

/** The checked coupon as `pricedLines` takes it. */
export const couponDiscount = (coupon: CheckedCoupon): Discounts['coupon'] =>
  coupon && {
    title: coupon.title,
    percents: new Map(coupon.discounts.map((one) => [one.productId, one.discountPercent])),
  };
