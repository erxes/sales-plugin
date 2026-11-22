import { fromAmountInput, toAmountInput } from 'erxes-ui';
import type { ProductScope } from '~/components/ScopeFields.tsx';
import type { CouponCampaign } from '@/loyalty/coupons/labels.ts';

// What the coupon and voucher campaign forms share: amounts typed in the currency's main unit,
// and the sales a campaign's codes or vouchers work on.

/** The restrictions as a campaign's form holds them: spends in the main unit as typed. */
export type RestrictionsDraft = {
  minimumSpend: number | null;
  maximumSpend: number | null;
  scope: Required<ProductScope>;
};

/** An amount the API keeps in the smallest unit, in the main unit a form shows. */
export const toMain = (amount: number | null, currency: string) =>
  amount === null ? null : Number(toAmountInput(amount, currency));

/** An amount typed in the main unit, in the smallest unit the API keeps. */
export const toSmallest = (amount: number | null, currency: string) =>
  amount === null ? null : fromAmountInput(String(amount), currency);

/** The form's values for a campaign's restrictions; none for a new campaign. */
export const restrictionsDraftOf = (
  restrictions: CouponCampaign['restrictions'] | undefined,
  currency: string,
): RestrictionsDraft => ({
  minimumSpend: toMain(restrictions?.minimumSpend ?? null, currency),
  maximumSpend: toMain(restrictions?.maximumSpend ?? null, currency),
  scope: {
    productIds: restrictions?.productIds ?? [],
    categoryIds: restrictions?.categoryIds ?? [],
    excludeCategoryIds: restrictions?.excludeCategoryIds ?? [],
    excludeProductIds: restrictions?.excludeProductIds ?? [],
  },
});

/** The restrictions the API takes from the checked form. */
export const restrictionsInputOf = (
  draft: RestrictionsDraft,
  currency: string,
): CouponCampaign['restrictions'] => ({
  ...draft.scope,
  minimumSpend: toSmallest(draft.minimumSpend, currency),
  maximumSpend: toSmallest(draft.maximumSpend, currency),
});
