import type { Client } from '@sales/api';
import { useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { usePoints } from '@/loyalty/labels.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import type { PointSource } from '@/loyalty/scores/labels.ts';
import { recordTypeOf } from './pointsQuery.ts';

type Insights = Awaited<ReturnType<Client['loyaltyPoints']['insights']>>;

type Ranked = Insights['topEarners'][number];

/** A short ranked list: who or what, then its figures. */
const Rows = ({
  title,
  description,
  columns,
  rows,
}: {
  title: string;
  description?: string;
  columns: string[];
  rows: { key: string; cells: ReactNode[] }[];
}) => {
  const { t } = useTranslation('sales');

  return (
    <SettingsSection title={title} description={description}>
      {rows.length ? (
        <div
          className={`grid gap-x-4 gap-y-1 text-xs ${columns.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}
        >
          {columns.map((label) => (
            <span key={label} className="font-medium text-accent-foreground">
              {label}
            </span>
          ))}
          {rows.flatMap((row) =>
            row.cells.map((cell, index) => (
              <span key={`${row.key}-${String(index)}`} className="min-w-0 truncate">
                {cell}
              </span>
            )),
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('nothing-yet', 'Nothing yet')}</p>
      )}
    </SettingsSection>
  );
};

/** Who a ranked line is: an owner, a team member or a branch. */
const Who = ({
  item,
  as,
  branches,
}: {
  item: Ranked;
  as: 'owner' | 'person' | 'branch';
  branches: Map<string, string>;
}) => {
  if (as === 'branch') return <>{branches.get(item.id) ?? item.id}</>;

  const type = as === 'person' ? 'user' : item.ownerType;

  return type ? <Owner type={type} id={item.id} /> : <>{item.id}</>;
};

/** The sums by group, record, person, branch and owner. */
export const InsightLists = ({ source, insights }: { source: PointSource; insights: Insights }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const { open } = useOpenRecord();
  const branches = new Map(useTeamOptions('branch').map((option) => [option.value, option.label]));
  const deal = source === 'deal';
  const figures = [t('earned', 'Earned'), t('spent', 'Spent'), t('net', 'Net')];

  const ranked = (list: Ranked[], as: 'owner' | 'person' | 'branch') =>
    list.map((item) => ({
      key: item.id,
      cells: [
        <Who key="who" item={item} as={as} branches={branches} />,
        points(item.earned),
        points(item.spent),
        points(item.net),
      ],
    }));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Rows
        title={deal ? t('by-pipeline', 'By pipeline') : t('by-pos', 'By POS')}
        columns={[deal ? t('pipeline', 'Pipeline') : t('pos', 'POS'), ...figures]}
        rows={insights.byGroup.map((group) => ({
          key: group.id ?? 'none',
          cells: [
            [group.parentName, group.name].filter(Boolean).join(' / '),
            points(group.earned + group.recalculatedEarned),
            points(group.spent + group.recalculatedSpent),
            points(group.net),
          ],
        }))}
      />
      <Rows
        title={deal ? t('top-deals', 'Top deals') : t('top-orders', 'Top orders')}
        columns={[
          deal ? t('deal', 'Deal') : t('pos-order', 'POS order'),
          t('earned', 'Earned'),
          t('net', 'Net'),
        ]}
        rows={insights.topSources.map((item) => ({
          key: item.id,
          cells: [
            <button
              key="open"
              type="button"
              className="truncate hover:underline"
              onClick={() => open({ contentType: recordTypeOf(source), contentId: item.id })}
            >
              {item.name}
            </button>,
            points(item.earned),
            points(item.net),
          ],
        }))}
      />
      <Rows
        title={t('top-earners', 'Top earners')}
        columns={[t('owner', 'Owner'), ...figures]}
        rows={ranked(insights.topEarners, 'owner')}
      />
      <Rows
        title={t('top-spenders', 'Top spenders')}
        columns={[t('owner', 'Owner'), ...figures]}
        rows={ranked(insights.topSpenders, 'owner')}
      />
      <Rows
        title={deal ? t('by-assignee', 'By assignee') : t('by-cashier', 'By cashier')}
        description={t('by-people-hint', 'A record with several people counts in full for each.')}
        columns={[deal ? t('assignee', 'Assignee') : t('cashier', 'Cashier'), ...figures]}
        rows={ranked(insights.byPeople, 'person')}
      />
      <Rows
        title={t('by-branch', 'By branch')}
        columns={[t('branch', 'Branch'), ...figures]}
        rows={ranked(insights.byBranch, 'branch')}
      />
    </div>
  );
};
