import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useDates } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { tierNameOf } from '@/loyalty/labels.ts';
import { useWallets } from '@/loyalty/record/accountRecord.ts';
import type { Assignment } from './labels.ts';

type Audience = Pick<Assignment, 'ownerType' | 'audience' | 'segmentId' | 'ownerIds'>;

/** How many the audience reaches now, as a run would find them; off until it names someone. */
export const useReach = ({ ownerType, audience, segmentId, ownerIds }: Audience) =>
  useQuery({
    ...orpc.loyaltyAssignments.preview.queryOptions({
      input: { ownerType, audience, segmentId, ownerIds },
    }),
    enabled:
      audience === 'segment' ? Boolean(segmentId) && ownerType !== 'user' : ownerIds.length > 0,
    retry: false,
  });

/** The owners an assignment reaches, after a number. */
const useOwnerWords = () => {
  const { t } = useTranslation('sales');

  return {
    customer: t('assignment-owner-customer', 'customers'),
    company: t('assignment-owner-company', 'companies'),
    user: t('assignment-owner-user', 'team members'),
  } satisfies Record<Assignment['ownerType'], string>;
};

/** The segment's name, as core's shared views have it. */
const useSegmentName = ({ ownerType, audience, segmentId }: Audience) => {
  const views = useQuery({
    ...core.views.list.queryOptions({
      input: { recordType: ownerType === 'company' ? 'company' : 'customer' },
    }),
    enabled: audience === 'segment' && ownerType !== 'user',
  });

  return views.data?.data.find((view) => view.id === segmentId)?.name ?? '…';
};

/** What each owner gets, in words. */
const useRewardWords = (assignment: Assignment) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const wallet = (useWallets().data ?? []).find((each) => each.id === assignment.walletId);

  const campaigns = useQuery({
    ...orpc.couponCampaigns.list.queryOptions({ input: { limit: 100 } }),
    enabled: assignment.reward === 'coupon',
  });

  const voucherCampaigns = useQuery({
    ...orpc.voucherCampaigns.list.queryOptions({ input: { limit: 100 } }),
    enabled: assignment.reward === 'voucher',
  });

  if (assignment.reward === 'coupon') {
    const campaign = campaigns.data?.items.find((each) => each.id === assignment.couponCampaignId);

    return t('assignment-gives-coupon', 'a {{campaign}} coupon code of their own', {
      campaign: campaign?.title ?? '…',
    });
  }

  if (assignment.reward === 'voucher') {
    const campaign = voucherCampaigns.data?.items.find(
      (each) => each.id === assignment.voucherCampaignId,
    );

    return t('voucher-assignment-gives', 'one voucher of {{campaign}}', {
      campaign: campaign?.title ?? '…',
    });
  }

  if (assignment.reward === 'tier') {
    return t('assignment-gives-tier', 'the {{tier}} tier of {{wallet}}', {
      tier: tierNameOf(wallet, assignment.tier),
      wallet: wallet?.name ?? '…',
    });
  }

  return t('assignment-gives-points', '{{points}} points of {{wallet}}', {
    points: format.number(assignment.points ?? 0),
    wallet: wallet?.name ?? '…',
  });
};

/** When it gives them, in words: daily ones reach newcomers each day. */
const useWhenWords = ({ schedule, runAt, endsAt }: Assignment) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  if (schedule === 'daily') {
    return endsAt
      ? t('assignment-when-daily-until', 'once each, and to newcomers every day until {{date}}', {
          date: dates.date(endsAt),
        })
      : t('assignment-when-daily', 'once each, and to newcomers every day');
  }

  return runAt
    ? t('assignment-when-once-at', 'once, on {{date}}', { date: dates.date(runAt) })
    : t('assignment-when-once', 'once');
};

/**
 * The assignment in one sentence: "Gives 500 points of Bonus to each of the 1,240 customers in
 * “VIP”, once."
 */
export const AssignmentSentence = ({ assignment }: { assignment: Assignment }) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const reach = useReach(assignment).data;
  const owners = useOwnerWords()[assignment.ownerType];
  const segment = useSegmentName(assignment);
  const reward = useRewardWords(assignment);
  const when = useWhenWords(assignment);
  const total = reach ? `${format.number(reach.count)}${reach.capped ? '+' : ''}` : '…';

  const audience =
    assignment.audience === 'segment'
      ? t('assignment-to-segment', 'each of the {{total}} {{owners}} in “{{segment}}”', {
          total,
          owners,
          segment,
        })
      : t('assignment-to-picked', 'each of the {{total}} picked {{owners}}', { total, owners });

  return (
    <p className="text-sm">
      {t('assignment-sentence', 'Gives {{reward}} to {{audience}}, {{when}}.', {
        reward,
        audience,
        when,
      })}
    </p>
  );
};
