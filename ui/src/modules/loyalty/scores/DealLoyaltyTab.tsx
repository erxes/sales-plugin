import { IconCircleCheck, IconCoins, IconStairsUp, IconArrowBackUp } from '@tabler/icons-react';
import { Badge, Button, Spinner, type TRecordSlotProps, useMoney, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RecordRows } from '~/components/RecordRows.tsx';
import { ErrorState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { DealDetail } from '~/lib/types.ts';
import { useDeal, useDealPipeline } from '@/deals/record/dealRecord.ts';
import { usePoints } from '@/loyalty/labels.ts';
import {
  type DealLoyalty,
  earnedUnder,
  pointsTotals,
  type Standing,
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
    const earnedHere = earnedUnder(data, row.campaignId);

    const why =
      row.error ??
      (data.owner ? row.skips.map(skipText).join(' · ') : null) ??
      t('earn-needs-customer', 'Choose the deal’s customer or company to earn');

    return (
      <li key={row.campaignId} className="flex items-start gap-2 px-2 py-1.5 text-sm">
        <IconCoins className="mt-0.5 size-4 flex-none text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">
            {[row.campaignTitle, row.programName].filter(Boolean).join(' · ')}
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
        <li key={row.programId} className="flex items-start gap-2 px-2 py-1.5 text-sm">
          <IconStairsUp className="mt-0.5 size-4 flex-none text-muted-foreground" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">
              {row.tierName
                ? t('sets-tier', 'Sets {{tier}} in {{program}}', {
                    tier: row.tierName,
                    program: row.programName,
                  })
                : t('sets-no-tier', 'No tier of {{program}} fits the amount', {
                    program: row.programName,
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

/** A key's line: what it moved, under which campaign, in which programme. */
const useStandingTitle = () => {
  const { t } = useTranslation('sales');

  return (row: Standing) =>
    [
      row.kind === 'earn'
        ? t('points-earned', 'Earned')
        : t('paid-with-points', 'Paid with points'),
      row.campaignTitle,
      row.programName ?? t('program-not-shared', 'A programme no longer shared with Sales'),
    ]
      .filter(Boolean)
      .join(' · ');
};

/**
 * What the deal stands at in core now, per programme and campaign: the points it earned and paid
 * with, and when it last changed.
 */
const StandingRows = ({ deal, data }: { deal: DealDetail; data: DealLoyalty }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const money = useMoney();
  const dates = useDates();
  const titleOf = useStandingTitle();

  return (
    <RecordRows loading={false} error={null} empty={!data.standing.length}>
      {data.standing.map((row) => (
        <li
          key={[row.programId, row.ownerType, row.ownerId, row.kind, row.campaignId].join(':')}
          className="flex flex-col gap-0.5 px-2 py-1.5 text-xs"
        >
          <span className="flex items-center gap-2">
            <span className="truncate font-medium">{titleOf(row)}</span>
            <span className="ml-auto flex-none tabular-nums">
              {row.kind === 'earn' ? '+' : '−'}
              {points(row.points)}
            </span>
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="truncate">
              {row.kind === 'spend'
                ? t('points-pay-amount', 'Pays {{amount}}', {
                    amount: money(row.amount, deal.currency),
                  })
                : t('points-for-amount', 'For a purchase of {{amount}}', {
                    amount: money(row.amount, deal.currency),
                  })}
            </span>
            <span className="ml-auto flex-none">{dates.dateTime(row.updatedAt)}</span>
          </span>
        </li>
      ))}
    </RecordRows>
  );
};

/** The points' history is core's, on the owner's Points tab: opened on top in the panel. */
const HistoryLink = ({ owner }: { owner: NonNullable<DealLoyalty['owner']> }) => {
  const { t } = useTranslation('sales');
  const { open } = useOpenRecord();

  return (
    <Button
      variant="ghost"
      size="sm"
      className="self-start"
      onClick={() => open({ contentType: `core:${owner.ownerType}`, contentId: owner.ownerId })}
    >
      {owner.ownerType === 'customer'
        ? t('points-history-on-customer', 'Points history: the customer’s Points tab')
        : t('points-history-on-company', 'Points history: the company’s Points tab')}
    </Button>
  );
};

/** Earned and paid-with points, as the deal stands in core. */
const Totals = ({ data }: { data: DealLoyalty }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const { earned, spent } = pointsTotals(data.standing);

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
      <Heading>{t('points-in-core', 'Points it stands at')}</Heading>
      <StandingRows deal={deal} data={data} />
      {data.owner && <HistoryLink owner={data.owner} />}
    </div>
  );
};

/**
 * Loyalty on a deal: what it earns where, the tiers it sets, and the points it stands at in core,
 * earned and paid with. The points' history is core's, on the customer or company.
 */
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
