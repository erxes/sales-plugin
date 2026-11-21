import { restateDealCouponQuietly } from '#/modules/loyalty/coupons/deals.ts';
import { restateDealPointsQuietly } from '#/modules/loyalty/scores/selling.ts';
import { repriceDeal } from '#/modules/pricing/deals.ts';

/**
 * After a change to a deal's lines has committed: pricing plans restate their discounts and
 * bonus lines first, then the coupon its discount on top, then the points the deal spends.
 */
export const followLines = async (orgId: string, dealId: string, userId: string) => {
  await repriceDeal(orgId, dealId);
  await restateDealCouponQuietly(orgId, dealId);
  await restateDealPointsQuietly(orgId, dealId, { createdBy: userId });
};
