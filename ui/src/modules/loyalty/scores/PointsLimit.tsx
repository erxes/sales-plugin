import { useQuery } from '@tanstack/react-query';
import { useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { usePoints } from '@/loyalty/labels.ts';

/**
 * How much of the deal a payment from the programme may pay, and the balance behind it: its
 * customer's, else its company's; nothing without either. The API refuses more than the payment
 * type's rules allow.
 */
export const usePointsLimit = (deal: DealDetail, programId: string | null | undefined) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const points = usePoints();

  const owner = deal.customerId
    ? { ownerType: 'customer' as const, ownerId: deal.customerId }
    : { ownerType: 'company' as const, ownerId: deal.companyId ?? '' };

  const limit = useQuery({
    ...orpc.loyaltyPoints.spendLimit.queryOptions({
      input: {
        ...owner,
        programId: programId ?? '',
        totalAmount: deal.totalAmount,
        target: { targetType: 'deal', targetId: deal.id },
      },
    }),
    enabled: Boolean(owner.ownerId && programId),
  });

  if (!programId || !limit.data) return null;

  const { balance, maxAmount, blocked } = limit.data;

  const held = { points: points(balance) };

  // Why the programme pays nothing of this deal.
  const hints = {
    belowMin: t('points-below-min', '{{points}} points: below the least to pay', held),
    empty: t('points-empty', '{{points}} points: not enough to pay', held),
  } satisfies Record<NonNullable<typeof blocked>, string>;

  return {
    maxAmount: blocked ? 0 : maxAmount,
    hint: blocked
      ? hints[blocked]
      : t('points-limit', 'Up to {{amount}} · {{points}} points', {
          amount: money(maxAmount, deal.currency),
          points: points(balance),
        }),
  };
};
