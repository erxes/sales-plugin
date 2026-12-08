import { useConfig } from '@/hooks/useConfig';
import { useCoupon } from './useCoupon';
import { useEarnPreview, usePointBalances } from './useLoyalty';

/** Everything the row under the buyer and the loyalty dialog show, in one place. */
export const useLoyaltySummary = () => {
  const { config } = useConfig();
  const { balances, loading } = usePointBalances();
  const { earn } = useEarnPreview();
  const coupon = useCoupon();

  return {
    ...coupon,
    loading,
    balances,
    // The programme this purchase earns into, else the first one held.
    program: balances.find((one) => one.programName === earn?.programName) ?? balances[0] ?? null,
    earns: Boolean(earn),
    acceptCoupons: config.pos.acceptCoupons,
    // A coupon needs no customer, so the row stays for it alone.
    visible:
      balances.length > 0 ||
      Boolean(earn) ||
      config.pos.acceptCoupons ||
      Boolean(coupon.couponCode),
  };
};

export type LoyaltySummary = ReturnType<typeof useLoyaltySummary>;
