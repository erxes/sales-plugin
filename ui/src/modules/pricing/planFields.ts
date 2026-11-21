import { useQuery } from '@tanstack/react-query';
import type { TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { APPLY_TYPES, PLAN_STATUSES, PLAN_TYPES, PRIORITIES, usePricingLabels } from './labels.ts';

// The plans' filter bar; the API applies each path (`api/src/modules/pricing/plans.ts`).

const options = <T extends string>(values: readonly T[], labels: { [K in T]: string }) =>
  values.map((value) => ({ value, label: labels[value] }));

const flag = (path: string, label: string): TListFilterField => ({
  path,
  label,
  type: 'boolean',
  icon: FIELD_ICONS.status,
});

/** What the plan is: its state, discount, priority and how it picks products. */
const useKindFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();

  return [
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(PLAN_STATUSES, labels.status),
    },
    {
      path: 'subject.type',
      label: t('discount', 'Discount'),
      type: 'select',
      icon: FIELD_ICONS.amount,
      options: options(PLAN_TYPES, labels.type),
    },
    {
      path: 'subject.priority',
      label: t('priority', 'Priority'),
      type: 'select',
      icon: FIELD_ICONS.priority,
      options: options(PRIORITIES, labels.priority),
    },
    {
      path: 'subject.applyType',
      label: t('apply-to', 'Pick by'),
      type: 'select',
      icon: FIELD_ICONS.category,
      options: options(APPLY_TYPES, labels.applyType),
    },
    {
      path: 'subject.productId',
      label: t('product', 'Product'),
      type: 'product',
      icon: FIELD_ICONS.product,
    },
  ];
};

/** Where and when it holds, its rules, and who made and changed it. */
const usePlaceFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const branches = useTeamOptions('branch');
  const departments = useTeamOptions('department');
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const pipelines = (boards.data ?? []).flatMap((board) =>
    board.pipelines.map((pipeline) => ({
      value: pipeline.id,
      label: `${board.name} › ${pipeline.name}`,
    })),
  );

  return [
    {
      path: 'subject.branchIds',
      label: t('branch', 'Branch'),
      type: 'select',
      icon: FIELD_ICONS.branch,
      options: branches,
    },
    {
      path: 'subject.departmentIds',
      label: t('department', 'Department'),
      type: 'select',
      icon: FIELD_ICONS.department,
      options: departments,
    },
    {
      path: 'subject.pipelineId',
      label: t('pipeline', 'Pipeline'),
      type: 'select',
      icon: FIELD_ICONS.pipeline,
      options: pipelines,
    },
    {
      path: 'subject.startDate',
      label: t('start-date', 'Start date'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    {
      path: 'subject.endDate',
      label: t('end-date', 'End date'),
      type: 'date',
      icon: FIELD_ICONS.closeDate,
    },
    flag('subject.hasPriceRules', t('price-rules', 'By total')),
    flag('subject.hasQuantityRules', t('quantity-rules', 'By quantity')),
    flag('subject.hasExpiryRules', t('expiry-rules', 'By age')),
    flag('subject.hasConditionRules', t('condition-rules', 'By condition')),
    flag('subject.scheduled', t('schedule', 'Schedule')),
    {
      path: 'subject.createdBy',
      label: t('created-by', 'Created by'),
      type: 'member',
      icon: FIELD_ICONS.members,
    },
    {
      path: 'subject.createdAt',
      label: t('created-at', 'Created'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    {
      path: 'subject.updatedAt',
      label: t('updated-at', 'Changed'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
  ];
};

export const usePlanFields = (): TListFilterField[] => [...useKindFields(), ...usePlaceFields()];
