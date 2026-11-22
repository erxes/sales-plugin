import { IconDiscount } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { SettingsForm } from '~/components/SettingsPage.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PricingPlan } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { BuyersSection } from './BuyersSection.tsx';
import { type PlanDraft, planDraftOf, planInputOf } from './draft.ts';
import { FixedPrices } from './FixedPrices.tsx';
import { GeneralSection } from './GeneralSection.tsx';
import { ProductsSection } from './ProductsSection.tsx';
import { RulesSection } from './RulesSection.tsx';
import { ScheduleSection } from './ScheduleSection.tsx';
import { WhereSection } from './WhereSection.tsx';

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    name: z.string().trim().min(1, t('name-needed', 'A name is needed')),
    value: z.number(t('number-needed', 'A number is needed')).min(0),
  });
};

/** Sales › Pricing › the plan, then its cards in one column, as a settings page has them. */
const PlanLayout = ({ title, children }: { title: string; children: ReactNode }) => {
  const { t } = useTranslation('sales');

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('pricing', 'Pricing'), to: paths.settingsPricing, icon: IconDiscount },
              { label: title },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">{children}</div>
      </ScrollArea>
    </PageContainer>
  );
};

const PlanForm = ({ plan, canChange }: { plan?: PricingPlan; canChange: boolean }) => {
  const navigate = useNavigate();

  const form = useForm<PlanDraft>({
    defaultValues: planDraftOf(plan),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.pricing.key()], () => void navigate(paths.settingsPricing)),
    mutationFn: (draft: PlanDraft) =>
      plan
        ? client.pricing.update({ id: plan.id, plan: planInputOf(draft) })
        : client.pricing.create(planInputOf(draft)),
  });

  return (
    <>
      <SettingsForm
        form={form}
        canChange={canChange}
        isNew={!plan}
        saving={save.isPending}
        onSave={(draft) => save.mutate(draft)}
      >
        <GeneralSection />
        <ProductsSection />
        <BuyersSection />
        <WhereSection />
        <RulesSection />
        <ScheduleSection />
      </SettingsForm>
      {plan?.type === 'fixed' && <FixedPrices planId={plan.id} canChange={canChange} />}
    </>
  );
};

/** `/sales/settings/pricing/:id` (`new` for a blank one): a pricing plan, card by card. */
export const PlanPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('pricing.manage');
  const isNew = id === 'new';

  const plan = useQuery({
    ...orpc.pricing.get.queryOptions({ input: { id } }),
    enabled: !isNew,
    retry: false,
  });

  if (isNew) {
    return (
      <PlanLayout title={t('new-plan', 'New plan')}>
        <PlanForm canChange={canChange} />
      </PlanLayout>
    );
  }

  return (
    <PlanLayout title={plan.data?.name ?? t('pricing-plan', 'Pricing plan')}>
      {plan.isPending && <Loading />}
      {plan.error && <ErrorState error={plan.error} retry={() => void plan.refetch()} />}
      {plan.data && (
        <PlanForm key={plan.data.updatedAt.toString()} plan={plan.data} canChange={canChange} />
      )}
    </PlanLayout>
  );
};
