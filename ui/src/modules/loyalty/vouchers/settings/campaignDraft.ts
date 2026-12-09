import {
  type RestrictionsDraft,
  restrictionsDraftOf,
  restrictionsInputOf,
  toMain,
  toSmallest,
} from '@/loyalty/restrictionsDraft.ts';
import type { VoucherCampaign, VoucherCampaignInput } from '@/loyalty/vouchers/labels.ts';

/**
 * The voucher campaign form: amounts in the currency's main unit as typed, dates as days, and a
 * kind kept while the type is bonus so switching back keeps it. Empty dates, limit and validity
 * are open.
 */
export type CampaignDraft = RestrictionsDraft & {
  title: string;
  description: string;
  status: VoucherCampaign['status'];
  startDate: Date | null;
  endDate: Date | null;
  finishDateOfUse: Date | null;
  voucherType: VoucherCampaign['voucherType'];
  kind: NonNullable<VoucherCampaign['kind']>;
  value: number | null;
  bonusProductId: string | null;
  bonusCount: number | null;
  ownerLimit: number | null;
  ownerLimitPeriod: VoucherCampaign['ownerLimitPeriod'];
  validityCount: number | null;
  validityUnit: VoucherCampaign['validityUnit'];
  buyScore: number | null;
  buyProgramId: string | null;
};

/** The tab of the campaign's page each field is on. */
export const CAMPAIGN_FIELD_TABS: Record<
  keyof CampaignDraft,
  'campaign' | 'gives' | 'restrictions' | 'limits' | 'buy'
> = {
  title: 'campaign',
  description: 'campaign',
  status: 'campaign',
  startDate: 'campaign',
  endDate: 'campaign',
  finishDateOfUse: 'campaign',
  voucherType: 'gives',
  kind: 'gives',
  value: 'gives',
  bonusProductId: 'gives',
  bonusCount: 'gives',
  minimumSpend: 'restrictions',
  maximumSpend: 'restrictions',
  scope: 'restrictions',
  ownerLimit: 'limits',
  ownerLimitPeriod: 'limits',
  validityCount: 'limits',
  validityUnit: 'limits',
  buyScore: 'buy',
  buyProgramId: 'buy',
};

/** The form's values for a campaign, or a blank discount campaign giving from now on. */
export const campaignDraftOf = (
  campaign: VoucherCampaign | undefined,
  currency: string,
): CampaignDraft => ({
  title: campaign?.title ?? '',
  description: campaign?.description ?? '',
  status: campaign?.status ?? 'active',
  startDate: campaign?.startDate ?? null,
  endDate: campaign?.endDate ?? null,
  finishDateOfUse: campaign?.finishDateOfUse ?? null,
  voucherType: campaign?.voucherType ?? 'discount',
  kind: campaign?.kind ?? 'percent',
  value:
    campaign?.voucherType === 'discount'
      ? campaign.kind === 'amount'
        ? toMain(campaign.value, currency)
        : campaign.value
      : null,
  bonusProductId: campaign?.bonusProductId ?? null,
  bonusCount: campaign?.bonusCount ?? 1,
  ...restrictionsDraftOf(campaign?.restrictions, currency),
  ownerLimit: campaign?.ownerLimit ?? null,
  ownerLimitPeriod: campaign?.ownerLimitPeriod ?? 'campaign',
  validityCount: campaign?.validityCount ?? null,
  validityUnit: campaign?.validityUnit ?? 'month',
  buyScore: campaign?.buyScore ?? null,
  buyProgramId: campaign?.buyProgramId ?? null,
});

/**
 * What the API takes from the checked form. The API drops what the campaign's type never uses:
 * a bonus campaign's discount and restrictions, a discount campaign's bonus product.
 */
export const campaignInputOf = (draft: CampaignDraft, currency: string): VoucherCampaignInput => ({
  title: draft.title,
  description: draft.description,
  status: draft.status,
  startDate: draft.startDate,
  endDate: draft.endDate,
  finishDateOfUse: draft.finishDateOfUse,
  voucherType: draft.voucherType,
  kind: draft.kind,
  value: (draft.kind === 'amount' ? toSmallest(draft.value, currency) : draft.value) ?? 0,
  restrictions: restrictionsInputOf(draft, currency),
  bonusProductId: draft.bonusProductId,
  bonusCount: draft.bonusCount,
  ownerLimit: draft.ownerLimit,
  ownerLimitPeriod: draft.ownerLimitPeriod,
  validityCount: draft.validityCount,
  validityUnit: draft.validityUnit,
  buyScore: draft.buyScore,
  buyProgramId: draft.buyScore === null ? null : draft.buyProgramId,
});
