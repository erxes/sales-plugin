import { memberQueries } from '@erxes/core-contract/client';
import { IconTimelineEvent } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { DisplayMenu, ListFilter, type TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { usePriorityLabels } from '~/components/pickers.tsx';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { type PipelineDetail, PRIORITIES } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { DEAL_TYPE } from './record/dealRecord.ts';

/** The deals' Display menu and `useListDisplay`: a board, a table or a timeline. */
export const DEALS_DISPLAY = 'sales-deals';

/**
 * The displays deals offer; the first, the board, shows until the member picks another. The
 * timeline is old erxes' Gantt view.
 */
export const useDealDisplays = () => {
  const { t } = useTranslation('sales');

  return [
    'board',
    'table',
    { key: 'timeline', label: t('timeline', 'Timeline'), icon: IconTimelineEvent },
  ] as const;
};

const option = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name });

/** Who works on the deals and when they were made. */
const usePeopleFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');

  return [
    {
      path: 'subject.assignedUserIds',
      label: t('assignees', 'Assignees'),
      type: 'member',
      icon: FIELD_ICONS.assignees,
    },
    { path: 'subject.createdBy', label: t('created-by', 'Created by'), type: 'member' },
    {
      path: 'subject.watcherIds',
      label: t('watchers', 'Watchers'),
      type: 'member',
      icon: FIELD_ICONS.members,
    },
    { path: 'subject.createdAt', label: t('created', 'Created'), type: 'date' },
  ];
};

/** Every field a pipeline's deals narrow by; the API applies them (`api/src/modules/deals/list.ts`). */
const useDealFields = (pipeline: PipelineDetail): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const priorities = usePriorityLabels();
  const departments = useTeamOptions('department');
  const branches = useTeamOptions('branch');

  return [
    { path: 'subject.name', label: t('name', 'Name'), type: 'text', icon: FIELD_ICONS.name },
    {
      path: 'subject.number',
      label: t('number', 'Number'),
      type: 'text',
      icon: FIELD_ICONS.number,
    },
    {
      path: 'subject.stageId',
      label: t('stage', 'Stage'),
      type: 'select',
      icon: FIELD_ICONS.stage,
      options: pipeline.stages.map(option),
    },
    ...usePeopleFields(),
    {
      path: 'subject.priority',
      label: t('priority', 'Priority'),
      type: 'select',
      icon: FIELD_ICONS.priority,
      options: PRIORITIES.map((value) => ({ value, label: priorities[value] })),
    },
    ...(pipeline.labels.length
      ? [
          {
            path: 'subject.labelIds',
            label: t('labels', 'Labels'),
            type: 'select',
            icon: FIELD_ICONS.labels,
            options: pipeline.labels.map(option),
          } satisfies TListFilterField,
        ]
      : []),
    {
      path: 'subject.departmentIds',
      label: t('departments', 'Departments'),
      type: 'select',
      icon: FIELD_ICONS.department,
      options: departments,
    },
    {
      path: 'subject.branchIds',
      label: t('branches', 'Branches'),
      type: 'select',
      icon: FIELD_ICONS.branch,
      options: branches,
    },
    {
      path: 'subject.totalAmount',
      label: t('amount', 'Amount'),
      type: 'number',
      icon: FIELD_ICONS.amount,
    },
    {
      path: 'subject.startDate',
      label: t('start-date', 'Start date'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    {
      path: 'subject.closeDate',
      label: t('close-date', 'Close date'),
      type: 'date',
      icon: FIELD_ICONS.closeDate,
    },
    { path: 'subject.isComplete', label: t('complete', 'Complete'), type: 'boolean' },
  ];
};

/**
 * Core's filter bar on the pipeline's deals, the count of those that match, and the Display
 * menu (board or table).
 */
export const DealsFilter = ({
  pipeline,
  filters,
}: {
  pipeline: PipelineDetail;
  filters: { filter?: string; search?: string };
}) => {
  const totals = useQuery(
    orpc.deals.totals.queryOptions({ input: { pipelineId: pipeline.id, ...filters } }),
  );

  return (
    <ListFilter
      id="sales-deals"
      recordType={DEAL_TYPE}
      members={memberQueries}
      fields={useDealFields(pipeline)}
      totalCount={totals.data?.reduce((all, total) => all + total.deals, 0)}
    >
      <DisplayMenu list={DEALS_DISPLAY} displays={useDealDisplays()} />
    </ListFilter>
  );
};
