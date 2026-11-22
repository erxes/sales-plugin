import { fromAmountInput, toAmountInput } from 'erxes-ui';
import type { ProductScope } from '~/components/ScopeFields.tsx';
import type { CampaignInput, CouponCampaign } from '@/loyalty/coupons/labels.ts';

/** The campaign form: amounts in the currency's main unit as typed, dates as days. */
export type CampaignDraft = {
  title: string;
  description: string;
  status: CouponCampaign['status'];
  startDate: Date | null;
  endDate: Date | null;
  finishDateOfUse: Date | null;
  kind: CouponCampaign['kind'];
  value: number | null;
  buyScore: number | null;
  buyWalletId: string | null;
  minimumSpend: number | null;
  maximumSpend: number | null;
  scope: Required<ProductScope>;
  /** One code everyone types, instead of generated ones. */
  oneCode: boolean;
  staticCode: string;
  size: number | null;
  codeLength: number | null;
  pattern: string;
  prefix: string;
  postfix: string;
  charSet: CouponCampaign['codeRule']['charSet'];
  usageLimit: number | null;
  redemptionLimitPerUser: number | null;
};

const toMain = (amount: number | null, currency: string) =>
  amount === null ? null : Number(toAmountInput(amount, currency));

const toSmallest = (amount: number | null, currency: string) =>
  amount === null ? null : fromAmountInput(String(amount), currency);

/** The form's values for a campaign, or a blank one running from today for a month. */
export const campaignDraftOf = (campaign: CouponCampaign | undefined, currency: string) => {
  const today = new Date();
  const rule = campaign?.codeRule;
  const restrictions = campaign?.restrictions;

  return {
    title: campaign?.title ?? '',
    description: campaign?.description ?? '',
    status: campaign?.status ?? 'active',
    startDate: campaign?.startDate ?? today,
    endDate: campaign?.endDate ?? new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000),
    finishDateOfUse: campaign?.finishDateOfUse ?? null,
    kind: campaign?.kind ?? 'percent',
    value:
      campaign?.kind === 'amount' ? toMain(campaign.value, currency) : (campaign?.value ?? null),
    buyScore: campaign?.buyScore ?? null,
    buyWalletId: campaign?.buyWalletId ?? null,
    minimumSpend: toMain(restrictions?.minimumSpend ?? null, currency),
    maximumSpend: toMain(restrictions?.maximumSpend ?? null, currency),
    scope: {
      productIds: restrictions?.productIds ?? [],
      categoryIds: restrictions?.categoryIds ?? [],
      excludeCategoryIds: restrictions?.excludeCategoryIds ?? [],
      excludeProductIds: restrictions?.excludeProductIds ?? [],
    },
    oneCode: Boolean(rule?.staticCode),
    staticCode: rule?.staticCode ?? '',
    size: rule?.size ?? 1,
    codeLength: rule?.codeLength ?? 6,
    pattern: rule?.pattern ?? '',
    prefix: rule?.prefix ?? '',
    postfix: rule?.postfix ?? '',
    charSet: rule?.charSet ?? ['A-Z', '0-9'],
    usageLimit: rule?.usageLimit ?? 1,
    redemptionLimitPerUser: rule === undefined ? 1 : rule.redemptionLimitPerUser,
  } satisfies CampaignDraft;
};

/** What the API takes from the checked form. */
export const campaignInputOf = (draft: CampaignDraft, currency: string): CampaignInput => ({
  title: draft.title,
  description: draft.description,
  status: draft.status,
  startDate: draft.startDate ?? new Date(),
  endDate: draft.endDate ?? new Date(),
  finishDateOfUse: draft.finishDateOfUse,
  kind: draft.kind,
  value: (draft.kind === 'amount' ? toSmallest(draft.value, currency) : draft.value) ?? 0,
  buyScore: draft.buyScore,
  buyWalletId: draft.buyScore === null ? null : draft.buyWalletId,
  restrictions: {
    ...draft.scope,
    minimumSpend: toSmallest(draft.minimumSpend, currency),
    maximumSpend: toSmallest(draft.maximumSpend, currency),
  },
  codeRule: {
    staticCode: draft.oneCode ? draft.staticCode : null,
    size: draft.size ?? 1,
    codeLength: draft.codeLength ?? 6,
    pattern: draft.pattern,
    prefix: draft.prefix,
    postfix: draft.postfix,
    charSet: draft.charSet,
    usageLimit: draft.usageLimit ?? 1,
    redemptionLimitPerUser: draft.redemptionLimitPerUser,
  },
});
