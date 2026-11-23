import { useConfig } from '@/hooks/useConfig';
import { useCoupon } from './useCoupon';
import { useEarnPreview, useLoyaltyAccount } from './useLoyalty';

/** Everything the row under the buyer and the loyalty dialog show, in one place. */
export const useLoyaltySummary = () => {
  const { config } = useConfig();
  const { account, loading } = useLoyaltyAccount();
  const { earn } = useEarnPreview();
  const coupon = useCoupon();
  const balances = (account?.balances ?? []).filter((one) => !one.archived);

  return {
    ...coupon,
    loading,
    balances,
    // The wallet this purchase earns into, else the first one held.
    wallet: balances.find((one) => one.walletName === earn?.walletName) ?? balances[0] ?? null,
    frozen: account?.status === 'frozen',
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
