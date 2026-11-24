import { IconAward, IconChartBar, IconCoins, IconWallet, IconX } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Button,
  ListFilter,
  PageContainer,
  PageHeader,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { OWNER_TYPES, useLoyaltyLabels } from '@/loyalty/labels.ts';
import { useWallets } from '@/loyalty/record/accountRecord.ts';
import { type PointSource, useScoreCampaigns } from '@/loyalty/scores/labels.ts';
import { recordTypeOf, useDrill } from './pointsQuery.ts';
import { PointsTable, useKindLabels, usePointEntries } from './PointsTable.tsx';

/** A deal's pipeline (on its board) or an order's POS, as filter options. */
const useGroupOptions = (source: PointSource) => {
  const boards = useQuery({
    ...orpc.boards.list.queryOptions({ input: {} }),
    enabled: source === 'deal',
  });

  const pos = useQuery({
    ...orpc.pos.list.queryOptions({ input: {} }),
    enabled: source === 'pos_order',
  });

  return source === 'deal'
    ? (boards.data ?? []).flatMap((board) =>
        board.pipelines.map((pipeline) => ({
          value: pipeline.id,
          label: `${board.name} / ${pipeline.name}`,
        })),
      )
    : (pos.data ?? []).map((item) => ({ value: item.id, label: item.name }));
};

/** Every field the entries narrow by; the API applies them (`api/src/modules/loyalty/scores/pointLog.ts`). */
const usePointFields = (source: PointSource): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const wallets = useWallets().data ?? [];
  const campaigns = useScoreCampaigns().data?.items ?? [];
  const groups = useGroupOptions(source);
  const branches = useTeamOptions('branch');
  const deal = source === 'deal';

  return [
    {
      path: 'subject.walletId',
      label: t('wallet', 'Wallet'),
      type: 'select',
      icon: IconWallet,
      options: wallets.map((wallet) => ({ value: wallet.id, label: wallet.name })),
    },
    {
      path: 'subject.campaignId',
      label: t('score-campaign', 'Score campaign'),
      type: 'select',
      icon: IconCoins,
      options: campaigns.map((campaign) => ({ value: campaign.id, label: campaign.title })),
    },
    {
      path: 'subject.action',
      label: t('action', 'Action'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: (['add', 'subtract', 'refund', 'expire', 'reset'] as const).map((value) => ({
        value,
        label: labels.action[value],
      })),
    },
    {
      path: 'subject.ownerType',
      label: t('owner-type', 'Owner type'),
      type: 'select',
      icon: FIELD_ICONS.customer,
      options: OWNER_TYPES.map((value) => ({ value, label: labels.ownerType[value] })),
    },
    {
      path: 'subject.groupId',
      label: deal ? t('pipeline', 'Pipeline') : t('pos', 'POS'),
      type: 'select',
      icon: FIELD_ICONS.pipeline,
      options: groups,
    },
    {
      path: 'subject.people',
      label: deal ? t('assignees', 'Assignees') : t('cashier', 'Cashier'),
      type: 'member',
      icon: deal ? FIELD_ICONS.assignees : FIELD_ICONS.cashier,
    },
    {
      path: 'subject.branchIds',
      label: t('branches', 'Branches'),
      type: 'select',
      icon: FIELD_ICONS.branch,
      options: branches,
    },
    { path: 'subject.points', label: t('points', 'Points'), type: 'number', icon: IconCoins },
    { path: 'subject.createdBy', label: t('created-by', 'Created by'), type: 'member' },
    { path: 'subject.createdAt', label: t('when', 'When'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

/** The sum the insights opened, as a chip that closes it. */
const DrillChip = () => {
  const { t } = useTranslation('sales');
  const kinds = useKindLabels();
  const { kind, period, clear } = useDrill();

  if (!kind && !period) return null;

  return (
    <Badge variant="secondary">
      {[kind && kinds[kind], period?.key].filter(Boolean).join(' · ')}
      <Button
        variant="ghost"
        size="icon"
        className="size-4"
        aria-label={t('clear', 'Clear')}
        onClick={clear}
      >
        <IconX />
      </Button>
    </Badge>
  );
};

/**
 * `/sales/loyalty/points/deals` and `/pos`: every point the source's records moved, newest
 * first. Its insights open a sum here, as a kind or a period.
 */
export const PointsPage = ({ source }: { source: PointSource }) => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const drill = useDrill();
  const query = usePointEntries(source, filters);
  const { open } = useOpenRecord();
  const deal = source === 'deal';
  const recordType = deal ? 'sales:loyalty_points_deal' : 'sales:loyalty_points_pos';

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconAward },
              { label: deal ? t('deal-points', 'Deal points') : t('pos-points', 'POS points') },
            ]}
          />
        </PageHeader.Start>
        <PageHeader.End>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link to={deal ? paths.dealPointInsights : paths.posPointInsights} />}
          >
            <IconChartBar />
            {t('insights', 'Insights')}
          </Button>
        </PageHeader.End>
      </PageHeader>
      <ViewBar recordType={recordType} allLabel={t('all-entries', 'All entries')}>
        <DrillChip />
        <ListFilter
          id={`sales-loyalty-points-${source}`}
          recordType={recordType}
          fields={usePointFields(source)}
          totalCount={query.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <PointsTable
        source={source}
        query={query}
        filtered={Boolean(filters.filter || drill.kind || drill.period)}
        onOpen={(id) => open({ contentType: recordTypeOf(source), contentId: id })}
        empty={
          <EmptyState
            icon={<IconCoins />}
            title={t('no-points-yet', 'No points moved yet')}
            description={
              deal
                ? t(
                    'no-deal-points-hint',
                    'Deals earn points in the stages loyalty settings name, and pay with them through a points payment.',
                  )
                : t(
                    'no-pos-points-hint',
                    'Paid orders earn the POS’s campaign, and pay with points through a points payment.',
                  )
            }
          />
        }
      />
    </PageContainer>
  );
};
