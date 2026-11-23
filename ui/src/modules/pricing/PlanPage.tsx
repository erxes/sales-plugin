import { IconDiscount, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers, useRemoveHandlers } from '~/lib/mutations.ts';
import type { PricingPlan } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { AudienceSection } from './AudienceSection.tsx';
import { DiscountSection } from './DiscountSection.tsx';
import { type PlanDraft, planDraftOf, planInputOf, type PlanStart } from './draft.ts';
import { FixedPrices } from './FixedPrices.tsx';
import { PlanSection } from './PlanSection.tsx';
import { ProductsSection } from './ProductsSection.tsx';
import { RulesSection } from './RulesSection.tsx';
import { TryCard } from './TryCard.tsx';
import { WhenSection } from './WhenSection.tsx';
import { WhereSection } from './WhereSection.tsx';

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    name: z.string().trim().min(1, t('name-needed', 'A name is needed')),
    value: z.number(t('number-needed', 'A number is needed')).min(0),
  });
};

/** Removing the plan with its fixed prices; it asks first. */
const DeleteSection = ({ plan }: { plan: PricingPlan }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.pricing.remove.mutationOptions(
      useRemoveHandlers([orpc.pricing.key()], () => void navigate(paths.settingsPricing)),
    ),
  );

  return (
    <SettingsSection
      title={t('delete-plan', 'Delete plan')}
      description={t('delete-plan-hint', 'Lines it priced keep their discounts until they change.')}
    >
      <Button
        type="button"
        variant="destructive"
        className="self-start"
        disabled={remove.isPending}
        onClick={() =>
          void confirm({
            message: t('remove-confirm', 'Delete {{name}}?', { name: plan.name }),
          }).then(() => remove.mutate({ id: plan.id }))
        }
      >
        <IconTrash />
        {t('delete-plan', 'Delete plan')}
      </Button>
    </SettingsSection>
  );
};

/**
 * The plan's cards in one form, saved by its bar, then what acts at once: fixed prices, trying a
 * sale and deleting. A new fixed plan stays open after Save, for its prices.
 */
const PlanForm = ({
  plan,
  start,
  posId,
  canChange,
}: {
  plan?: PricingPlan;
  start?: PlanStart;
  /** The POS a new plan was added from, where trying a sale starts. */
  posId?: string | null;
  canChange: boolean;
}) => {
  const navigate = useNavigate();
  const handlers = useMutationHandlers([orpc.pricing.key()]);

  const form = useForm<PlanDraft>({
    defaultValues: planDraftOf(plan, start),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    onError: handlers.onError,
    mutationFn: (draft: PlanDraft) =>
      plan
        ? client.pricing.update({ id: plan.id, plan: planInputOf(draft) })
        : client.pricing.create(planInputOf(draft)),
    onSuccess: async (saved) => {
      await handlers.onSuccess();
      void navigate(
        !plan && saved.type === 'fixed'
          ? paths.settingsPricingPlan(saved.id)
          : paths.settingsPricing,
      );
    },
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
        <PlanSection />
        <DiscountSection saved={Boolean(plan)} />
        <ProductsSection />
        <WhereSection />
        <AudienceSection />
        <RulesSection />
        <WhenSection />
      </SettingsForm>
      {plan?.type === 'fixed' && <FixedPrices planId={plan.id} canChange={canChange} />}
      <TryCard form={form} planId={plan?.id} posId={posId} />
      {plan && canChange && <DeleteSection plan={plan} />}
    </>
  );
};

/**
 * `/sales/settings/pricing/:id` (`new` for a blank one, which a POS's page starts in its branch
 * and department): a pricing plan, card by card.
 */
export const PlanPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const [params] = useSearchParams();
  const canChange = useMe().can('pricing.manage');
  const isNew = id === 'new';

  const plan = useQuery({
    ...orpc.pricing.get.queryOptions({ input: { id } }),
    enabled: !isNew,
    retry: false,
  });

  const parent = { label: t('pricing', 'Pricing'), to: paths.settingsPricing, icon: IconDiscount };

  if (isNew) {
    const start = {
      branchIds: params.getAll('branchId'),
      departmentIds: params.getAll('departmentId'),
    };

    return (
      <SettingsPage parent={parent} title={t('new-plan', 'New plan')}>
        <PlanForm start={start} posId={params.get('posId')} canChange={canChange} />
      </SettingsPage>
    );
  }

  return (
    <SettingsPage
      parent={parent}
      title={plan.data?.name ?? t('pricing-plan', 'Pricing plan')}
      query={plan}
    >
      {plan.data && (
        <PlanForm key={plan.data.updatedAt.toString()} plan={plan.data} canChange={canChange} />
      )}
    </SettingsPage>
  );
};
