import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { LoyaltyProgram, OwnerType } from '~/lib/types.ts';

export const OWNER_TYPES = ['customer', 'company', 'user'] satisfies OwnerType[];

/** The words for the loyalty values the API names. */
export const useLoyaltyLabels = () => {
  const { t } = useTranslation('sales');

  return {
    ownerType: {
      customer: t('customer', 'Customer'),
      company: t('company', 'Company'),
      user: t('team-member', 'Team member'),
    } satisfies Record<OwnerType, string>,
  };
};

/** A tier's name in its programme, or a dash for none. */
export const tierNameOf = (
  program: Pick<LoyaltyProgram, 'tiers'> | undefined,
  key: string | null,
) => (key && program?.tiers.find((tier) => tier.key === key)?.name) || '—';

/** Points in the UI's language, grouped as numbers are. */
export const usePoints = () => useFormat().number;
