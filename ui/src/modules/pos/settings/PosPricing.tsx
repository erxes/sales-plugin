import { IconChevronRight, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import type { PosDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { usePricingLabels } from '@/pricing/labels.ts';
import { usePlanSummary } from '@/pricing/summary.ts';

/** A new plan's page, started in the POS's branch and department, and tried at the POS. */
const newPlanFor = (pos: PosDetail) => {
  const start = new URLSearchParams({ posId: pos.id });

  if (pos.branchId) start.append('branchId', pos.branchId);

  if (pos.departmentId) start.append('departmentId', pos.departmentId);

  return `${paths.settingsPricingPlan('new')}?${start.toString()}`;
};

/**
 * The pricing plans that price at this POS: those of its branch and department, or of anywhere,
 * that are not for some deals only. Each opens its page; a new one starts where the POS is.
 */
export const PosPricing = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const labels = usePricingLabels();
  const summary = usePlanSummary();

  const plans = useQuery(orpc.pricing.atPos.queryOptions({ input: { posId: pos.id } }));

  return (
    <SettingsSection
      title={t('pos-pricing', 'Pricing plans')}
      description={t(
        'pos-pricing-hint',
        'The plans that price at this POS, by its branch and department. Menu prices change at its next sync.',
      )}
      action={
        me.can('pricing.manage') && (
          <Button variant="secondary" nativeButton={false} render={<Link to={newPlanFor(pos)} />}>
            <IconPlus />
            {t('add-plan', 'Add plan')}
          </Button>
        )
      }
    >
      {plans.isPending && <Loading />}
      {plans.error && <ErrorState error={plans.error} retry={() => void plans.refetch()} />}
      {plans.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('pos-no-plans', 'No plan prices here yet.')}
        </p>
      )}
      <div className="flex flex-col">
        {plans.data?.map((plan) => (
          <Button
            key={plan.id}
            variant="ghost"
            className="h-auto w-full justify-start"
            nativeButton={false}
            render={<Link to={paths.settingsPricingPlan(plan.id)} />}
          >
            <span className="min-w-0 flex-1 truncate text-left font-medium">{plan.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {summary.discount(plan)} · {labels.priority[plan.priority ?? 'none']}
            </span>
            {plan.status !== 'active' && (
              <Badge variant="secondary">{labels.status[plan.status]}</Badge>
            )}
            <IconChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </Button>
        ))}
      </div>
    </SettingsSection>
  );
};
