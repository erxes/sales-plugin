import { IconDiscount, IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Button,
  ListFilter,
  PageContainer,
  PageHeader,
  type RecordTableColumnDef,
  useListFilterParams,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { PricingPlan } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { usePricingLabels } from './labels.ts';
import { usePlanFields } from './planFields.ts';

const PAGE = 50;

const Changed = ({ plan }: { plan: PricingPlan }) => (
  <TextCell>{useDates().dateTime(plan.updatedAt)}</TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<PricingPlan>[] => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();

  return [
    column<PricingPlan>('name', t('name', 'Name'), FIELD_ICONS.name, 240, (plan) => (
      <NameCell onOpen={() => onOpen(plan.id)}>{plan.name}</NameCell>
    )),
    column<PricingPlan>('status', t('status', 'Status'), FIELD_ICONS.status, 110, (plan) => (
      <TextCell>{labels.status[plan.status]}</TextCell>
    )),
    column<PricingPlan>('type', t('discount', 'Discount'), FIELD_ICONS.amount, 140, (plan) => (
      <TextCell>
        {plan.type === 'percentage'
          ? `${labels.type.percentage} ${String(plan.value)}%`
          : labels.type[plan.type]}
      </TextCell>
    )),
    column<PricingPlan>(
      'applyType',
      t('apply-to', 'Pick by'),
      FIELD_ICONS.category,
      130,
      (plan) => <TextCell>{labels.applyType[plan.applyType]}</TextCell>,
    ),
    column<PricingPlan>(
      'priority',
      t('priority', 'Priority'),
      FIELD_ICONS.priority,
      150,
      (plan) => <TextCell>{labels.priority[plan.priority ?? 'none']}</TextCell>,
    ),
    column<PricingPlan>('updatedAt', t('updated-at', 'Changed'), FIELD_ICONS.date, 170, (plan) => (
      <Changed plan={plan} />
    )),
  ];
};

/** `/sales/settings/pricing`: the pricing plans, newest change first; a name opens the plan's page. */
export const PlansPage = () => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.settingsPricingPlan(id));
  const add = useMe().can('pricing.manage') ? () => open('new') : undefined;

  const plans = useInfiniteQuery(
    orpc.pricing.list.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const addButton = add && (
    <Button onClick={add}>
      <IconPlus />
      {t('add-plan', 'Add plan')}
    </Button>
  );

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb items={[{ label: t('pricing', 'Pricing'), icon: IconDiscount }]} />
        </PageHeader.Start>
        {addButton && <PageHeader.End>{addButton}</PageHeader.End>}
      </PageHeader>
      <ViewBar recordType="sales:pricing_plan" allLabel={t('all-plans', 'All plans')}>
        <ListFilter
          id="sales-pricing"
          recordType="sales:pricing_plan"
          fields={usePlanFields()}
          totalCount={plans.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <CursorTable
        tableId="sales_pricing_plans"
        columns={useColumns(open)}
        rows={plans.data?.pages.flatMap((page) => page.items) ?? []}
        loading={plans.isPending}
        error={plans.error}
        retry={() => void plans.refetch()}
        hasNextPage={plans.hasNextPage}
        fetchNextPage={() => void plans.fetchNextPage()}
        filtered={Boolean(filters.filter || filters.search)}
        empty={
          <EmptyState
            icon={<IconDiscount />}
            title={t('no-plans', 'No pricing plans yet')}
            description={t(
              'no-plans-hint',
              'A plan discounts products by who buys, where, when and how many.',
            )}
            action={addButton}
          />
        }
      />
    </PageContainer>
  );
};
