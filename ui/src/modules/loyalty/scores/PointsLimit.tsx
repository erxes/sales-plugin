import { useQuery } from '@tanstack/react-query';
import { useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { usePoints } from '@/loyalty/labels.ts';

/**
 * How much of the deal a payment from the wallet may pay, and the balance behind it; nothing
 * until the deal has a customer. The API refuses more than the wallet's spending rules allow.
 */
export const usePointsLimit = (deal: DealDetail, walletId: string | null | undefined) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const points = usePoints();
  const customerId = deal.customerId;

  const limit = useQuery({
    ...orpc.loyaltyPoints.spendLimit.queryOptions({
      input: {
        ownerType: 'customer',
        ownerId: customerId ?? '',
        walletId: walletId ?? '',
        totalAmount: deal.totalAmount,
        target: { targetType: 'deal', targetId: deal.id },
      },
    }),
    enabled: Boolean(customerId && walletId),
  });

  if (!walletId || !limit.data) return null;

  const { balance, maxAmount, blocked } = limit.data;

  const held = { points: points(balance) };

  // Why core's quote lets the wallet pay nothing of this deal.
  const hints = {
    frozen: t('account-frozen', 'The account is frozen'),
    closed: t('account-closed', 'The account is closed'),
    archived: t('wallet-archived', 'The wallet is archived'),
    minBalance: t('points-below-min', '{{points}} points: below the least to pay', held),
    maxShare: t(
      'points-share-nothing',
      '{{points}} points: the wallet’s share of this sale is nothing',
      held,
    ),
    step: t('points-below-step', '{{points}} points: less than one step', held),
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
