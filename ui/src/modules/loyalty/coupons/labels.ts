import type { Client } from '@sales/api';
import { useTranslation } from 'react-i18next';

type Output<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

export type Coupon = Output<Client['coupons']['list']>['items'][number];

export type CouponCampaign = Output<Client['couponCampaigns']['get']>;

export type CampaignInput = Parameters<Client['couponCampaigns']['create']>[0];

export const COUPON_STATUSES = ['new', 'in_use', 'done'] as const satisfies Coupon['status'][];

export const CAMPAIGN_STATUSES = [
  'active',
  'draft',
  'trash',
] as const satisfies CouponCampaign['status'][];

export const COUPON_KINDS = ['percent', 'amount'] as const satisfies CouponCampaign['kind'][];

export const CHAR_SETS = [
  'A-Z',
  'a-z',
  '0-9',
  'А-Я',
  'а-я',
] as const satisfies CouponCampaign['codeRule']['charSet'];

/** The words for a coupon's and a campaign's states and kinds. */
export const useCouponLabels = () => {
  const { t } = useTranslation('sales');

  return {
    status: {
      new: t('coupon-new', 'Unused'),
      in_use: t('coupon-in-use', 'In use'),
      done: t('coupon-done', 'Used up'),
    } satisfies Record<Coupon['status'], string>,
    campaignStatus: {
      active: t('active', 'Active'),
      draft: t('draft', 'Draft'),
      trash: t('trash', 'Trash'),
    } satisfies Record<CouponCampaign['status'], string>,
    kind: {
      percent: t('coupon-percent', 'Percent off'),
      amount: t('coupon-amount', 'Amount off'),
    } satisfies Record<CouponCampaign['kind'], string>,
  };
};
