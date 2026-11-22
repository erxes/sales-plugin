import type { Client } from '@sales/api';
import { useTranslation } from 'react-i18next';
import { useCouponLabels } from '@/loyalty/coupons/labels.ts';

type Output<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

/** A campaign with how many vouchers it has given and how many of them were used. */
export type VoucherCampaign = Output<Client['voucherCampaigns']['get']>;

export type VoucherCampaignInput = Parameters<Client['voucherCampaigns']['create']>[0];

/** A voucher as lists show it: its campaign's title, when it stops working and its state. */
export type Voucher = Output<Client['vouchers']['list']>['items'][number];

/** A voucher with the sales it is on and what happened to it, oldest first. */
export type VoucherDetail = Output<Client['vouchers']['get']>;

export type VoucherHistoryRow = VoucherDetail['history'][number];

/** A voucher's state as the screens show it: an open one past its end is `expired`. */
export const VOUCHER_STATES = [
  'new',
  'held',
  'used',
  'cancelled',
  'expired',
] as const satisfies Voucher['state'][];

/** The states a voucher still works in. */
export const OPEN_STATES = ['new', 'held'] as const satisfies Voucher['state'][];

export const VOUCHER_SOURCES = [
  'manual',
  'assignment',
  'automation',
  'purchase',
] as const satisfies Voucher['source'][];

export const VOUCHER_TYPES = [
  'discount',
  'bonus',
] as const satisfies VoucherCampaign['voucherType'][];

export const OWNER_LIMIT_PERIODS = [
  'campaign',
  'year',
  'month',
] as const satisfies VoucherCampaign['ownerLimitPeriod'][];

export const VALIDITY_UNITS = [
  'day',
  'week',
  'month',
] as const satisfies VoucherCampaign['validityUnit'][];

/**
 * The words for vouchers and their campaigns: a campaign's type, a discount's kind, a campaign's
 * status (as coupon campaigns word them), the period an owner limit counts over, the unit of
 * how long a voucher works, and a voucher's state, where it came from and each step of its
 * history.
 */
export const useVoucherLabels = () => {
  const { t } = useTranslation('sales');
  const coupon = useCouponLabels();

  return {
    type: {
      discount: t('voucher-type-discount', 'Discount'),
      bonus: t('voucher-type-bonus', 'Free product'),
    } satisfies Record<VoucherCampaign['voucherType'], string>,
    state: {
      new: t('voucher-state-new', 'Unused'),
      held: t('voucher-state-held', 'On a sale'),
      used: t('voucher-state-used', 'Used'),
      cancelled: t('voucher-state-cancelled', 'Cancelled'),
      expired: t('voucher-state-expired', 'Expired'),
    } satisfies Record<Voucher['state'], string>,
    source: {
      manual: t('voucher-source-manual', 'Given by hand'),
      assignment: t('voucher-source-assignment', 'Assignment'),
      automation: t('voucher-source-automation', 'Automation'),
      purchase: t('voucher-source-purchase', 'Bought with points'),
    } satisfies Record<Voucher['source'], string>,
    action: {
      issued: t('voucher-action-issued', 'Given'),
      held: t('voucher-action-held', 'Held on a sale'),
      released: t('voucher-action-released', 'Released by the sale'),
      used: t('voucher-action-used', 'Used'),
      returned: t('voucher-action-returned', 'Returned with the sale'),
      cancelled: t('voucher-action-cancelled', 'Cancelled'),
      marked_used: t('voucher-action-marked-used', 'Marked used'),
      extended: t('voucher-action-extended', 'Extended'),
    } satisfies Record<VoucherHistoryRow['action'], string>,
    kind: coupon.kind,
    campaignStatus: coupon.campaignStatus,
    ownerLimitPeriod: {
      campaign: t('voucher-limit-campaign', 'Over the whole campaign'),
      year: t('voucher-limit-year', 'Each calendar year'),
      month: t('voucher-limit-month', 'Each calendar month'),
    } satisfies Record<VoucherCampaign['ownerLimitPeriod'], string>,
    validityUnit: {
      day: t('days', 'Days'),
      week: t('weeks', 'Weeks'),
      month: t('months', 'Months'),
    } satisfies Record<VoucherCampaign['validityUnit'], string>,
  };
};
