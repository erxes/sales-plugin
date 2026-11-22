import { IconCircleCheck, IconCoins, IconStairsUp, IconArrowBackUp } from '@tabler/icons-react';
import { Badge, Spinner, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RecordRows } from '~/components/RecordRows.tsx';
import { ErrorState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { DealDetail } from '~/lib/types.ts';
import { useDeal, useDealPipeline } from '@/deals/record/dealRecord.ts';
import { useLoyaltyLabels, usePoints } from '@/loyalty/labels.ts';
import {
  type DealLoyalty,
  pointsTotals,
  useDealLoyalty,
  useSeesDealLoyalty,
  useSkipText,
} from './dealLoyalty.ts';

const Heading = ({ children }: { children: string }) => (
  <h3 className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">{children}</h3>
);

/** Stage ids as their names, in the pipeline's order. */
const useStageNames = (deal: DealDetail) => {
  const stages = useDealPipeline(deal).data?.stages ?? [];

  return (ids: string[]) =>
    stages
      .filter((stage) => ids.includes(stage.id))
      .map((stage) => stage.name)
      .join(', ');
};

/** Per campaign: the points the deal earns, where, and whether it already has. */
const EarnRows = ({ deal, data }: { deal: DealDetail; data: DealLoyalty }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const skipText = useSkipText();
  const stageNames = useStageNames(deal);

  return data.earns.map((row) => {
    const here = row.stageIds.includes(deal.stageId);
    const earnedHere = data.entries.some((entry) => entry.campaignId === row.campaignId);

    const why =
      row.error ??
      (data.customerId ? row.skips.map(skipText).join(' · ') : null) ??
      t('earn-needs-customer', 'Choose the deal’s customer to earn');

    return (
      <li key={row.campaignId} className="flex items-start gap-2 px-2 py-1.5 text-sm">
        <IconCoins className="mt-0.5 size-4 flex-none text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">
            {row.campaignTitle} · {row.walletName}
          </span>
          <span className="text-xs text-muted-foreground">
            {here
              ? t('earns-here', 'Earns in this stage')
              : t('earns-at', 'Earns when the deal reaches {{stages}}', {
                  stages: stageNames(row.stageIds),
                })}
            {row.points === null || row.points === 0 ? ` · ${why}` : ''}
          </span>
        </span>
        {row.points !== null && row.points > 0 && (
          <span className="flex-none font-semibold tabular-nums text-success">
            +{points(row.points)}
          </span>
        )}
        {here && earnedHere && <IconCircleCheck className="size-4 flex-none text-success" />}
      </li>
    );
  });
};

/** The tiers the deal's amount sets, and the stages that give everything back. */
const TierAndRefundRows = ({ deal, data }: { deal: DealDetail; data: DealLoyalty }) => {
  const { t } = useTranslation('sales');
  const stageNames = useStageNames(deal);

  return (
    <>
      {data.tiers.map((row) => (
        <li key={row.walletId} className="flex items-start gap-2 px-2 py-1.5 text-sm">
          <IconStairsUp className="mt-0.5 size-4 flex-none text-muted-foreground" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">
              {row.tierName
                ? t('sets-tier', 'Sets {{tier}} in {{wallet}}', {
                    tier: row.tierName,
                    wallet: row.walletName,
                  })
                : t('sets-no-tier', 'No tier of {{wallet}} fits the amount', {
                    wallet: row.walletName,
                  })}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('at-stages', 'At {{stages}}', { stages: stageNames(row.stageIds) })}
              {row.onlyUpgrade ? ` · ${t('never-lowers', 'never lowers a tier')}` : ''}
            </span>
          </span>
        </li>
      ))}
      {data.refundStageIds.length > 0 && (
        <li className="flex items-start gap-2 px-2 py-1.5 text-sm">
          <IconArrowBackUp className="mt-0.5 size-4 flex-none text-muted-foreground" />
          <span className="text-xs text-muted-foreground">
            {t(
              'refunds-at',
              'Moving to {{stages}} gives back everything the deal earned and paid',
              {
                stages: stageNames(data.refundStageIds),
              },
            )}
          </span>
        </li>
      )}
    </>
  );
};

/** What the deal moved, oldest first: points and tiers, who did it and when. */
const HistoryRows = ({ data }: { data: DealLoyalty }) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const points = usePoints();
  const dates = useDates();
  const members = useMembers([...data.entries, ...data.tierLogs].map((row) => row.createdBy));
  const by = (id: string | null) => (id ? nameOf(members.get(id)) : '');

  return (
    <RecordRows loading={false} error={null} empty={!data.entries.length && !data.tierLogs.length}>
      {data.entries.map((entry) => (
        <li key={entry.id} className="flex flex-col gap-0.5 px-2 py-1.5 text-xs">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium">
              {[labels.action[entry.action], entry.campaignTitle, entry.walletName]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="ml-auto flex-none tabular-nums">
              {entry.points > 0 ? '+' : ''}
              {points(entry.points)}
            </span>
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="truncate">
              {[entry.description, entry.viaName ?? by(entry.createdBy)]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="ml-auto flex-none">{dates.dateTime(entry.createdAt)}</span>
          </span>
        </li>
      ))}
      {data.tierLogs.map((log) => (
        <li key={log.id} className="flex items-center gap-2 px-2 py-1.5 text-xs">
          <span className="truncate font-medium">
            {t('tier-change-in', '{{from}} → {{to}} in {{wallet}}', {
              from: log.fromTierName ?? '—',
              to: log.toTierName ?? '—',
              wallet: log.walletName,
            })}
          </span>
          <span className="ml-auto flex-none text-muted-foreground">
            {dates.dateTime(log.createdAt)}
          </span>
        </li>
      ))}
    </RecordRows>
  );
};

/** Earned, spent and net points, by the deal's own entries. */
const Totals = ({ data }: { data: DealLoyalty }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const { earned, spent } = pointsTotals(data.entries);

  return (
    <div className="flex flex-wrap gap-2 px-2 pt-2">
      <Badge variant="secondary">
        {t('points-earned-n', 'Earned {{points}}', { points: points(earned) })}
      </Badge>
      <Badge variant="secondary">
        {t('points-spent-n', 'Paid with {{points}}', { points: points(spent) })}
      </Badge>
    </div>
  );
};

const Body = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const loyalty = useDealLoyalty(deal);
  const managesCampaigns = useMe().sees('loyalty_campaign.manage');

  if (loyalty.error)
    return <ErrorState error={loyalty.error} retry={() => void loyalty.refetch()} />;

  if (!loyalty.data) return <Spinner area="lg" />;

  const data = loyalty.data;
  const nothing = !data.earns.length && !data.tiers.length && !data.refundStageIds.length;

  return (
    <div className="flex flex-col pb-3">
      <Totals data={data} />
      <Heading>{t('where-it-earns', 'Where this deal earns')}</Heading>
      {nothing ? (
        <p className="px-2 text-xs text-muted-foreground">
          {t('no-earning-here', 'No campaign earns in this pipeline.')}{' '}
          {managesCampaigns && (
            <Link to={paths.settingsScoreCampaigns} className="text-primary hover:underline">
              {t('set-up-earning', 'Set where deals earn')}
            </Link>
          )}
        </p>
      ) : (
        <ul>
          <EarnRows deal={deal} data={data} />
          <TierAndRefundRows deal={deal} data={data} />
        </ul>
      )}
      <Heading>{t('points-history', 'Points history')}</Heading>
      <HistoryRows data={data} />
    </div>
  );
};

/** Loyalty on a deal: what it earns where, what it earned, paid and gave back, and its tiers. */
export const DealLoyaltyTab = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const sees = useSeesDealLoyalty();
  const deal = useDeal(contentId);

  if (!sees) {
    return (
      <p className="p-3 text-sm text-muted-foreground">
        {t('no-loyalty-access', 'You don’t have access to loyalty.')}
      </p>
    );
  }

  if (deal.error) return <ErrorState error={deal.error} retry={() => void deal.refetch()} />;

  if (!deal.data) return <Spinner area="lg" />;

  return <Body deal={deal.data} />;
};
