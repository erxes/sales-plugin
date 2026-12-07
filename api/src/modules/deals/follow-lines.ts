import { restateDealCouponQuietly } from '#/modules/loyalty/coupons/deals.ts';
import { queueRestateQuietly } from '#/modules/loyalty/scores/jobs.ts';
import { restateDealVouchersQuietly } from '#/modules/loyalty/vouchers/dealRestate.ts';
import type { Actor } from '#/modules/loyalty/vouchers/history.ts';
import { repriceDeal } from '#/modules/pricing/deals.ts';

/**
 * After a change to a deal's lines, customer or company has committed: pricing plans restate
 * their discounts and bonus lines first, then the coupon and the vouchers theirs on top, then the
 * deal's points follow in a job.
 */
export const followLines = async (orgId: string, dealId: string, by: Actor) => {
  await repriceDeal(orgId, dealId);
  await restateDealCouponQuietly(orgId, dealId);
  await restateDealVouchersQuietly(orgId, dealId, by);
  await queueRestateQuietly(orgId, { targetType: 'deal', targetId: dealId });
};
