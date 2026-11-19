import { IconAward } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PageContainer, PageHeader, ScrollArea, useListFilterParams } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Picker } from '~/components/Picker.tsx';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { orpc } from '~/orpc.ts';
import { usePoints } from '@/loyalty/labels.ts';
import type { PointSource } from '@/loyalty/scores/labels.ts';
import { InsightLists } from './InsightLists.tsx';
import { drillPath, type Interval, INTERVALS, type Kind } from './pointsQuery.ts';
import { useKindLabels } from './PointsTable.tsx';

const listPathOf = (source: PointSource) =>
  source === 'deal' ? paths.dealPoints : paths.posPoints;

/** One number of the summary, opening the entries behind it when it has a kind. */
const Figure = ({ label, value, to }: { label: string; value: string; to?: string }) => (
  <div className="flex flex-col gap-1 rounded-md border p-3">
    <span className="text-xs text-muted-foreground">{label}</span>
    {to ? (
      <Link to={to} className="text-lg font-semibold hover:underline">
        {value}
      </Link>
    ) : (
      <span className="text-lg font-semibold">{value}</span>
    )}
  </div>
);

/** The points moved per day, week or month, each period opening its entries. */
const Timeline = ({ source, filter }: { source: PointSource; filter?: string }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const [interval, setInterval] = useState<Interval>('day');

  const timeline = useQuery(
    orpc.loyaltyPoints.timeline.queryOptions({
      input: { source, filter, interval },
    }),
  );

  const intervals: Record<Interval, string> = {
    day: t('by-day', 'By day'),
    week: t('by-week', 'By week'),
    month: t('by-month', 'By month'),
  };

  return (
    <SettingsSection
      title={t('timeline', 'Timeline')}
      description={t(
        'points-timeline-hint',
        'What moved in each period, and the running net of these records.',
      )}
      action={
        <Picker
          variant="outline"
          className="w-32"
          label={t('interval', 'Interval')}
          options={INTERVALS.map((value) => ({ value, label: intervals[value] }))}
          value={interval}
          onChange={(value) => setInterval(INTERVALS.find((item) => item === value) ?? 'day')}
        />
      }
    >
      <div className="grid grid-cols-5 gap-x-4 gap-y-1 text-xs">
        {[
          t('period', 'Period'),
          t('earned', 'Earned'),
          t('spent', 'Spent'),
          t('net', 'Net'),
          t('running', 'Running'),
        ].map((label) => (
          <span key={label} className="font-medium text-accent-foreground">
            {label}
          </span>
        ))}
        {(timeline.data?.buckets ?? [])
          .toReversed()
          .filter((bucket) => bucket.net !== 0 || bucket.earned !== 0 || bucket.spent !== 0)
          .flatMap((bucket) => [
            <Link
              key={`${bucket.key}-key`}
              className="hover:underline"
              to={drillPath(listPathOf(source), { interval, period: bucket.key })}
            >
              {bucket.key}
            </Link>,
            <span key={`${bucket.key}-earned`}>
              {points(bucket.earned + bucket.recalculatedEarned)}
            </span>,
            <span key={`${bucket.key}-spent`}>
              {points(bucket.spent + bucket.recalculatedSpent)}
            </span>,
            <span key={`${bucket.key}-net`}>{points(bucket.net)}</span>,
            <span key={`${bucket.key}-cumulative`}>{points(bucket.cumulative)}</span>,
          ])}
      </div>
    </SettingsSection>
  );
};

/**
 * `/sales/loyalty/insights/deals` and `/pos`: what the source's records moved, summed, by
 * group, record, person, branch and owner, and over time. A sum opens the entries behind it.
 */
export const InsightsPage = ({ source }: { source: PointSource }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const kinds = useKindLabels();
  const { filter } = useListFilterParams();
  const deal = source === 'deal';

  const insights = useQuery(
    orpc.loyaltyPoints.insights.queryOptions({ input: { source, filter } }),
  );

  const summary = insights.data?.summary;
  const to = (kind: Kind) => drillPath(listPathOf(source), { kind });

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconAward },
              {
                label: deal ? t('deal-points', 'Deal points') : t('pos-points', 'POS points'),
                to: listPathOf(source),
              },
              { label: t('insights', 'Insights') },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6">
          {insights.isPending && <Loading />}
          {insights.error && (
            <ErrorState error={insights.error} retry={() => void insights.refetch()} />
          )}
          {summary && insights.data && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Figure label={kinds.earned} value={points(summary.earned)} to={to('earned')} />
                <Figure label={kinds.spent} value={points(summary.spent)} to={to('spent')} />
                <Figure
                  label={kinds.refunded}
                  value={points(summary.refunded)}
                  to={to('refunded')}
                />
                <Figure
                  label={kinds.recalculated}
                  value={points(summary.recalculatedEarned + summary.recalculatedSpent)}
                  to={to('recalculated')}
                />
                <Figure label={kinds.other} value={points(summary.other)} to={to('other')} />
                <Figure label={t('net', 'Net')} value={points(summary.net)} />
                <Figure
                  label={deal ? t('deals', 'Deals') : t('pos-orders', 'POS orders')}
                  value={points(summary.sourceCount)}
                />
                <Figure label={t('owners', 'Owners')} value={points(summary.ownerCount)} />
              </div>
              <Timeline source={source} filter={filter} />
              <InsightLists source={source} insights={insights.data} />
            </>
          )}
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
