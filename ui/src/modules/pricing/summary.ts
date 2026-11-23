import { useQuery } from '@tanstack/react-query';
import { useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { useDates } from '~/lib/format.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { PricingPlan } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { AUDIENCE_LISTS } from './audience.ts';
import { usePricingLabels } from './labels.ts';

// A plan in a few words: what it gives, on which products, where, for whom and when. The list
// shows them as columns and the plan's page as one line under its name.

type Summed = Pick<
  PricingPlan,
  | 'type'
  | 'value'
  | 'applyType'
  | 'productIds'
  | 'categoryIds'
  | 'tagIds'
  | 'segmentIds'
  | 'bundles'
  | 'branchIds'
  | 'departmentIds'
  | 'boardId'
  | 'pipelineId'
  | 'stageId'
  | 'startDate'
  | 'endDate'
  | 'activeWindows'
  | 'priceRules'
  | 'quantityRules'
  | 'expiryRules'
  | 'conditionRules'
> &
  Partial<Pick<PricingPlan, (typeof AUDIENCE_LISTS)[number]>>;

const useDiscount = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const money = useMoney();
  const currency = useOrgCurrency() ?? 'MNT';

  return (plan: Summed) => {
    switch (plan.type) {
      case 'percentage':
        return t('percent-off', '{{value}}% off', { value: plan.value });
      case 'subtraction':
        return t('amount-off-of', '{{value}} off', { value: money(plan.value, currency) });
      default:
        return labels.type[plan.type];
    }
  };
};

const useProducts = () => {
  const { t } = useTranslation('sales');

  return (plan: Summed) => {
    switch (plan.applyType) {
      case 'product':
        return t('n-products', '{{count}} products', {
          count: plan.productIds.length,
          defaultValue_one: '{{count}} product',
        });
      case 'category':
        return t('n-categories', '{{count}} categories', {
          count: plan.categoryIds.length,
          defaultValue_one: '{{count}} category',
        });
      case 'tag':
        return t('n-tags', '{{count}} tags', {
          count: plan.tagIds.length,
          defaultValue_one: '{{count}} tag',
        });
      case 'segment':
        return t('n-product-views', '{{count}} product views', {
          count: plan.segmentIds.length,
          defaultValue_one: '{{count}} product view',
        });
      case 'bundle':
        return t('n-bundles', '{{count}} bundles', {
          count: plan.bundles.length,
          defaultValue_one: '{{count}} bundle',
        });
    }
  };
};

/** The names of the branches, departments and pipeline the plan holds in, or "Everywhere". */
const useWhere = () => {
  const { t } = useTranslation('sales');
  const branches = new Map(useTeamOptions('branch').map((team) => [team.value, team.label]));
  const departments = new Map(useTeamOptions('department').map((team) => [team.value, team.label]));
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const places = new Map(
    (boards.data ?? []).flatMap((board) => [
      [board.id, board.name] as const,
      ...board.pipelines.map(
        (pipeline) => [pipeline.id, `${board.name} › ${pipeline.name}`] as const,
      ),
    ]),
  );

  return (plan: Summed) => {
    const names = [
      ...plan.branchIds.map((id) => branches.get(id) ?? id),
      ...plan.departmentIds.map((id) => departments.get(id) ?? id),
      ...(plan.pipelineId || plan.boardId
        ? [places.get(plan.pipelineId ?? plan.boardId ?? '') ?? t('a-pipeline', 'A pipeline')]
        : []),
    ];

    return names.length ? names.join(', ') : t('everywhere', 'Everywhere');
  };
};

/** The dates and schedule the plan holds on, or "Any time". */
const useWhen = () => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return (plan: Summed) => {
    const range =
      plan.startDate && plan.endDate
        ? `${dates.date(plan.startDate)} – ${dates.date(plan.endDate)}`
        : plan.startDate
          ? t('from-date', 'From {{date}}', { date: dates.date(plan.startDate) })
          : plan.endDate
            ? t('until-date', 'Until {{date}}', { date: dates.date(plan.endDate) })
            : '';

    const times = plan.activeWindows.length
      ? t('n-times', 'at {{count}} times', {
          count: plan.activeWindows.length,
          defaultValue_one: 'at set times',
        })
      : '';

    return [range, times].filter(Boolean).join(', ') || t('any-time', 'Any time');
  };
};

/** Who and how much: the buyers it names and the conditions it waits for. */
const useConditions = () => {
  const { t } = useTranslation('sales');

  return (plan: Summed) => {
    const named = AUDIENCE_LISTS.some((list) => (plan[list]?.length ?? 0) > 0);

    const rules =
      plan.priceRules.length +
      plan.quantityRules.length +
      plan.expiryRules.length +
      plan.conditionRules.length;

    return [
      named && t('some-buyers', 'some buyers'),
      rules > 0 &&
        t('n-conditions', '{{count}} conditions', {
          count: rules,
          defaultValue_one: '{{count}} condition',
        }),
    ]
      .filter(Boolean)
      .join(', ');
  };
};

export const usePlanSummary = () => {
  const discount = useDiscount();
  const products = useProducts();
  const where = useWhere();
  const when = useWhen();
  const conditions = useConditions();

  return { discount, products, where, when, conditions };
};
