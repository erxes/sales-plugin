import { IconDiscount, IconDots, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import {
  Button,
  DropdownMenu,
  ListFilter,
  PageContainer,
  type RecordTableColumnDef,
  useConfirm,
  useListFilterParams,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useRemoveHandlers } from '~/lib/mutations.ts';
import type { PricingPlan } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { usePricingLabels } from './labels.ts';
import { usePlanFields } from './planFields.ts';
import { usePlanSummary } from './summary.ts';

const PAGE = 50;

/** A row's menu: open the plan, or delete it after asking. */
const PlanMenu = ({ row }: { row: { original: PricingPlan } }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const plan = row.original;

  const remove = useMutation(
    orpc.pricing.remove.mutationOptions(useRemoveHandlers([orpc.pricing.key()])),
  );

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('row-actions', '{{name}} actions', { name: plan.name })}
          />
        }
      >
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        <DropdownMenu.Item onClick={() => void navigate(paths.settingsPricingPlan(plan.id))}>
          <IconPencil />
          {t('edit', 'Edit')}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          variant="destructive"
          onClick={() =>
            void confirm({
              message: t('remove-confirm', 'Delete {{name}}?', { name: plan.name }),
            }).then(() => remove.mutate({ id: plan.id }))
          }
        >
          <IconTrash />
          {t('delete', 'Delete')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

const NoHeader = () => null;

/** The row menu's column, first as in core's tables; one cell, so an open menu stays open. */
const MENU_COLUMN: RecordTableColumnDef<PricingPlan> = {
  id: 'more',
  header: NoHeader,
  size: 36,
  cell: PlanMenu,
};

const Changed = ({ plan }: { plan: PricingPlan }) => (
  <TextCell>{useDates().dateTime(plan.updatedAt)}</TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<PricingPlan>[] => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const summary = usePlanSummary();

  return [
    column<PricingPlan>('name', t('name', 'Name'), FIELD_ICONS.name, 220, (plan) => (
      <NameCell onOpen={() => onOpen(plan.id)}>{plan.name}</NameCell>
    )),
    column<PricingPlan>('status', t('status', 'Status'), FIELD_ICONS.status, 100, (plan) => (
      <TextCell>{labels.status[plan.status]}</TextCell>
    )),
    column<PricingPlan>('type', t('discount', 'Discount'), FIELD_ICONS.amount, 140, (plan) => (
      <TextCell>{summary.discount(plan)}</TextCell>
    )),
    column<PricingPlan>(
      'applyType',
      t('products', 'Products'),
      FIELD_ICONS.category,
      130,
      (plan) => <TextCell>{summary.products(plan)}</TextCell>,
    ),
    column<PricingPlan>('priority', t('prices-as', 'Prices'), FIELD_ICONS.priority, 140, (plan) => (
      <TextCell>{labels.priority[plan.priority ?? 'none']}</TextCell>
    )),
    column<PricingPlan>('where', t('pricing-where', 'Where'), FIELD_ICONS.branch, 200, (plan) => (
      <TextCell>{summary.where(plan)}</TextCell>
    )),
    column<PricingPlan>('when', t('when', 'When'), FIELD_ICONS.date, 180, (plan) => (
      <TextCell>{summary.when(plan)}</TextCell>
    )),
    column<PricingPlan>('updatedAt', t('updated-at', 'Changed'), FIELD_ICONS.date, 160, (plan) => (
      <Changed plan={plan} />
    )),
  ];
};

/** `/sales/settings/pricing`: the pricing plans, newest change first; a name opens the plan's page. */
export const PlansPage = () => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const navigate = useNavigate();
  const canChange = useMe().can('pricing.manage');
  const open = (id: string) => void navigate(paths.settingsPricingPlan(id));
  const add = canChange ? () => open('new') : undefined;
  const columns = useColumns(open);

  const plans = useInfiniteQuery(
    orpc.pricing.list.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <PageContainer>
      <SettingsHeader
        title={t('pricing', 'Pricing')}
        icon={IconDiscount}
        addLabel={t('add-plan', 'Add plan')}
        onAdd={add}
      />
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
        columns={canChange ? [MENU_COLUMN, ...columns] : columns}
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
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-plan', 'Add plan')}
                </Button>
              )
            }
          />
        }
      />
    </PageContainer>
  );
};
