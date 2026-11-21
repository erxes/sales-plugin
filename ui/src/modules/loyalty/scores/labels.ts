import type { Client } from '@sales/api';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Probability } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Output<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

export type ScoreCampaign = Output<Client['scoreCampaigns']['get']>;

export type ScoreCampaignInput = Parameters<Client['scoreCampaigns']['create']>[0];

export type EarnRow = ScoreCampaign['earnTable']['rows'][number];

export type DealRule = Output<Client['loyaltyDealRules']['list']>[number];

export type PointSource = Parameters<Client['loyaltyPoints']['list']>[0]['source'];

export type PointRow = Output<Client['loyaltyPoints']['list']>['items'][number];

export const SCORE_STATUSES = [
  'active',
  'draft',
  'archived',
] as const satisfies ScoreCampaign['status'][];

/** What each kind of row may be, the first being the default. */
export const VALUE_TYPES = {
  base: ['multiplier', 'percent'],
  bonus: ['percent', 'fixed', 'multiplier'],
} as const satisfies Record<EarnRow['kind'], EarnRow['valueType'][]>;

export const SOURCES = ['deal', 'pos_order'] as const satisfies PointSource[];

/** The words for score campaigns' values. */
export const useScoreLabels = () => {
  const { t } = useTranslation('sales');

  return {
    status: {
      active: t('active', 'Active'),
      draft: t('draft', 'Draft'),
      archived: t('archived', 'Archived'),
    } satisfies Record<ScoreCampaign['status'], string>,
    kind: {
      base: t('earn-row-base', 'Base'),
      bonus: t('earn-row-bonus', 'Bonus'),
    } satisfies Record<EarnRow['kind'], string>,
    valueType: {
      percent: t('earn-percent', 'Percent of the amount'),
      multiplier: t('earn-multiplier', 'Times the amount'),
      fixed: t('earn-fixed', 'Fixed points'),
    } satisfies Record<EarnRow['valueType'], string>,
    source: {
      deal: t('deals', 'Deals'),
      pos_order: t('pos-orders', 'POS orders'),
    } satisfies Record<PointSource, string>,
    amountSource: {
      paid: t('amount-paid', 'What was paid with money'),
      total: t('amount-total', 'The whole total'),
    } satisfies Record<ScoreCampaign['earnTable']['amountSource'], string>,
    rounding: {
      none: t('rounding-none', 'Keep fractions'),
      floor: t('rounding-floor', 'Round down'),
      round: t('rounding-round', 'Round to nearest'),
    } satisfies Record<ScoreCampaign['earnTable']['rounding'], string>,
  };
};

/** Every score campaign but archived ones, in the order members set. */
export const useScoreCampaigns = () =>
  useQuery(orpc.scoreCampaigns.list.queryOptions({ input: { limit: 100 } }));

/** Score campaigns as picker options. */
export const useCampaignOptions = () =>
  (useScoreCampaigns().data?.items ?? []).map((campaign) => ({
    value: campaign.id,
    label: `${campaign.title} · ${campaign.walletName}`,
  }));

const useLiveWallets = () =>
  (useQuery(orpc.loyaltyWallets.list.queryOptions({ input: {} })).data ?? []).filter(
    (wallet) => !wallet.archivedAt,
  );

/** Live wallets as picker options. */
export const useWalletOptions = () =>
  useLiveWallets().map((wallet) => ({ value: wallet.id, label: wallet.name }));

/**
 * Wallets a deal or an order may set the tier of, as picker options: live ones with tiers that
 * don't follow purchases over time.
 */
export const useTierWalletOptions = () =>
  useLiveWallets()
    .filter((wallet) => wallet.tiers.length > 0 && !wallet.tierMeasure)
    .map((wallet) => ({ value: wallet.id, label: wallet.name }));

/** A stage probability in words: Won, Lost, or the percent. */
export const useProbabilityLabel = () => {
  const { t } = useTranslation('sales');

  return (value: Probability) =>
    value === 'won' ? t('won', 'Won') : value === 'lost' ? t('lost', 'Lost') : `${value}%`;
};

/** Where a rule has deals earn, in a line: the pipeline's stages, or a probability across a board. */
export const useRulePlace = () => {
  const { t } = useTranslation('sales');
  const probability = useProbabilityLabel();

  return (rule: DealRule) => {
    if (rule.reach === 'specific_stages') {
      return `${rule.pipelineName ?? '—'}: ${rule.earnStageNames.join(', ')}`;
    }

    const stages = rule.earnProbability ? probability(rule.earnProbability) : '—';

    return rule.reach === 'every_pipeline'
      ? t('board-stages-of', '{{board}}: every {{probability}} stage', {
          board: rule.boardName ?? '—',
          probability: stages,
        })
      : t('every-board-stages-of', 'Every board: every {{probability}} stage', {
          probability: stages,
        });
  };
};
