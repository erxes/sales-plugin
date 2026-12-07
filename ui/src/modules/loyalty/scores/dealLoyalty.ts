import type { Client } from '@sales/api';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

export type DealLoyalty = Awaited<ReturnType<Client['loyaltyPoints']['ofDeal']>>;

/** What the deal stands at in core for one wallet, owner and campaign, earned or paid with. */
export type Standing = DealLoyalty['standing'][number];

type Ahead = DealLoyalty['earns'][number];

type Skip = Ahead['skips'][number];

/** Members who see loyalty, or sell, see what a deal earns. */
export const useSeesDealLoyalty = () => {
  const me = useMe();

  return me.sees('loyalty.view') || me.sees('deal.manage');
};

/** What the deal earns under the campaign stands in core. */
export const earnedUnder = (data: DealLoyalty, campaignId: string) =>
  data.standing.some(
    (row) => row.direction === 'earn' && row.campaignId === campaignId && row.points > 0,
  );

/** The deal earns under a campaign where it stands, but core doesn't hold the points yet. */
const earningPending = (data: DealLoyalty | undefined, deal: DealDetail) =>
  Boolean(
    data?.earns.some(
      (row) =>
        row.stageIds.includes(deal.stageId) &&
        (row.points ?? 0) > 0 &&
        !earnedUnder(data, row.campaignId),
    ),
  );

/**
 * The deal's loyalty, asked again whenever the deal changes. Core takes what it earns in a job
 * once a move has committed, so while the deal stands where it earns and core holds nothing yet,
 * it asks again.
 */
export const useDealLoyalty = (deal: DealDetail) => {
  const sees = useSeesDealLoyalty();
  const options = orpc.loyaltyPoints.ofDeal.queryOptions({ input: { dealId: deal.id } });

  return useQuery({
    ...options,
    queryKey: [...options.queryKey, deal.updatedAt],
    enabled: sees,
    refetchInterval: (query) =>
      earningPending(query.state.data, deal) && query.state.dataUpdateCount < 5 ? 1500 : false,
  });
};

/** The points the deal stands at in core: earned, and paid with, in every wallet. */
export const pointsTotals = (standing: Standing[]) => {
  const sum = (direction: Standing['direction']) =>
    standing
      .filter((row) => row.direction === direction)
      .reduce((total, row) => total + row.points, 0);

  return { earned: sum('earn'), spent: sum('spend') };
};

/** Why a campaign earns the deal nothing now, in words. */
export const useSkipText = () => {
  const { t } = useTranslation('sales');

  return (skip: Skip) => {
    switch (skip.reason) {
      case 'no-rows':
        return t('skip-no-rows', 'The campaign has no earning rows');
      case 'no-tier-value':
        return t('skip-no-tier-value', 'Nothing set for the customer’s tier');
      case 'conditions-not-met':
        return t('skip-conditions', 'Its rows’ conditions aren’t met');
      case 'no-amount':
        return skip.amountSource === 'paid'
          ? t('skip-no-paid', 'Nothing paid with money yet')
          : t('skip-no-total', 'The deal has no amount');
      case 'rounded-to-zero':
        return t('skip-rounded', 'Rounds to zero points');
      case 'not-eligible':
        return t('skip-not-in-segment', 'The customer isn’t in the campaign’s segment');
    }
  };
};
