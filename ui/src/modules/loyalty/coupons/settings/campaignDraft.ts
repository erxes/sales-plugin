import type { CampaignInput, CouponCampaign } from '@/loyalty/coupons/labels.ts';
import {
  type RestrictionsDraft,
  restrictionsDraftOf,
  restrictionsInputOf,
  toMain,
  toSmallest,
} from '@/loyalty/restrictionsDraft.ts';

/** The campaign form: amounts in the currency's main unit as typed, dates as days. */
export type CampaignDraft = RestrictionsDraft & {
  title: string;
  description: string;
  status: CouponCampaign['status'];
  startDate: Date | null;
  endDate: Date | null;
  finishDateOfUse: Date | null;
  kind: CouponCampaign['kind'];
  value: number | null;
  buyScore: number | null;
  buyProgramId: string | null;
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

/** The tab of the campaign's page each field is on. */
export const CAMPAIGN_FIELD_TABS: Record<
  keyof CampaignDraft,
  'campaign' | 'discount' | 'restrictions' | 'codes'
> = {
  title: 'campaign',
  description: 'campaign',
  status: 'campaign',
  startDate: 'campaign',
  endDate: 'campaign',
  finishDateOfUse: 'campaign',
  kind: 'discount',
  value: 'discount',
  buyScore: 'discount',
  buyProgramId: 'discount',
  minimumSpend: 'restrictions',
  maximumSpend: 'restrictions',
  scope: 'restrictions',
  oneCode: 'codes',
  staticCode: 'codes',
  size: 'codes',
  codeLength: 'codes',
  pattern: 'codes',
  prefix: 'codes',
  postfix: 'codes',
  charSet: 'codes',
  usageLimit: 'codes',
  redemptionLimitPerUser: 'codes',
};

/** The form's values for a campaign, or a blank one running from today for a month. */
export const campaignDraftOf = (campaign: CouponCampaign | undefined, currency: string) => {
  const today = new Date();
  const rule = campaign?.codeRule;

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
    buyProgramId: campaign?.buyProgramId ?? null,
    ...restrictionsDraftOf(campaign?.restrictions, currency),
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
  buyProgramId: draft.buyScore === null ? null : draft.buyProgramId,
  restrictions: restrictionsInputOf(draft, currency),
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
