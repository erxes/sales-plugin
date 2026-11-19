import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { LoyaltyAccount, LoyaltyEntry, LoyaltyWallet, OwnerType } from '~/lib/types.ts';

export const OWNER_TYPES = ['customer', 'company', 'user'] satisfies OwnerType[];

export const ACCOUNT_STATUSES = ['active', 'frozen', 'closed'] satisfies LoyaltyAccount['status'][];

/** The words for the loyalty values the API names. */
export const useLoyaltyLabels = () => {
  const { t } = useTranslation('sales');

  return {
    ownerType: {
      customer: t('customer', 'Customer'),
      company: t('company', 'Company'),
      user: t('team-member', 'Team member'),
    } satisfies Record<OwnerType, string>,
    status: {
      active: t('active', 'Active'),
      frozen: t('frozen', 'Frozen'),
      closed: t('closed', 'Closed'),
    } satisfies Record<LoyaltyAccount['status'], string>,
    action: {
      add: t('points-added', 'Added'),
      subtract: t('points-spent', 'Spent'),
      refund: t('points-refunded', 'Refunded'),
      expire: t('points-expired', 'Expired'),
      reset: t('points-reset', 'Reset'),
    } satisfies Record<LoyaltyEntry['action'], string>,
    resetPeriod: {
      never: t('reset-never', 'Never'),
      monthly: t('reset-monthly', 'Every month'),
      yearly: t('reset-yearly', 'Every year'),
    } satisfies Record<LoyaltyWallet['resetPeriod'], string>,
    tierReset: {
      keep: t('tier-reset-keep', 'Keep each account’s tier'),
      none: t('tier-reset-none', 'Clear tiers'),
      lowest: t('tier-reset-lowest', 'Move everyone to the lowest tier'),
    } satisfies Record<LoyaltyWallet['resetTierTo'], string>,
    expiryMode: {
      none: t('expiry-none', 'Points never expire'),
      calendar: t('expiry-calendar', 'Points expire at each reset'),
      rolling: t('expiry-rolling', 'Points expire months after they are earned'),
    } satisfies Record<LoyaltyWallet['expiryMode'], string>,
    frozenBlocks: {
      spending: t('frozen-blocks-spending', 'Spending only: a frozen account still earns'),
      all: t('frozen-blocks-all', 'Earning and spending'),
    } satisfies Record<LoyaltyWallet['frozenBlocks'], string>,
  };
};

/** A tier's name in its wallet, or a dash for none. */
export const tierNameOf = (wallet: Pick<LoyaltyWallet, 'tiers'> | undefined, key: string | null) =>
  (key && wallet?.tiers.find((tier) => tier.key === key)?.name) || '—';

/** Points in the UI's language, grouped as numbers are. */
export const usePoints = () => useFormat().number;
