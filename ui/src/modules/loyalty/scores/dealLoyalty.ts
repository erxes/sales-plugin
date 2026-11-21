import type { Client } from '@sales/api';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

export type DealLoyalty = Awaited<ReturnType<Client['loyaltyPoints']['ofDeal']>>;

type Ahead = DealLoyalty['earns'][number];

type Skip = Ahead['skips'][number];

/** Members who see loyalty, or sell, see what a deal earns. */
export const useSeesDealLoyalty = () => {
  const me = useMe();

  return me.sees('loyalty.view') || me.sees('deal.manage');
};

/** The deal earns under the campaign where it stands, but the entry isn't written yet. */
const earningPending = (data: DealLoyalty | undefined, deal: DealDetail) =>
  Boolean(
    data?.earns.some(
      (row) =>
        row.stageIds.includes(deal.stageId) &&
        (row.points ?? 0) > 0 &&
        !data.entries.some((entry) => entry.campaignId === row.campaignId),
    ),
  );

/**
 * The deal's loyalty, asked again whenever the deal changes. Earning follows a move once it has
 * committed, so while the deal stands where it earns and nothing is written yet, it asks again.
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

/** What each wallet's points did on the deal: earned and spent, after what was given back. */
export const pointsTotals = (entries: DealLoyalty['entries']) => {
  const actionOf = new Map(entries.map((entry) => [entry.id, entry.action]));
  let earned = 0;
  let spent = 0;

  for (const entry of entries) {
    const action =
      entry.action === 'refund' ? actionOf.get(entry.sourceEntryId ?? '') : entry.action;

    if (action === 'add') earned += entry.points;

    if (action === 'subtract') spent -= entry.points;
  }

  return { earned, spent };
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
      case 'held-past-reset':
        return t('skip-held', 'Points would only free up after the wallet resets');
      case 'not-eligible':
        return t('skip-not-eligible', 'The customer isn’t in the wallet’s segment');
    }
  };
};
