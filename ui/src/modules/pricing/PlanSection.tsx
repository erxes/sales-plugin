import { useDeferredValue } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PlanDraft } from './draft.ts';
import { ChoiceSetting } from './fields.tsx';
import { PLAN_STATUSES, usePricingLabels } from './labels.ts';
import { usePlanSummary } from './summary.ts';

/** What the plan being edited does, in one line: its discount, products, place and time. */
const Sentence = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const summary = usePlanSummary();

  // Any change rewrites the line from the form as it stands. The values are watched, not read with
  // getValues: the React Compiler keeps a getValues call's first answer.
  const plan = useDeferredValue(useWatch({ control, compute: (values) => ({ ...values }) }));
  const conditions = summary.conditions(plan);

  return (
    <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">
      {t('plan-sentence', '{{discount}} on {{products}} · {{priority}} · {{where}} · {{when}}', {
        discount: summary.discount(plan),
        products: summary.products(plan),
        priority: labels.priority[plan.priority],
        where: summary.where(plan),
        when: summary.when(plan),
      })}
      {conditions && ` · ${t('only-with', 'only with {{conditions}}', { conditions })}`}
    </p>
  );
};

/** The plan's name and state, and what it does in a line. */
export const PlanSection = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();

  return (
    <SettingsSection
      title={t('pricing-general', 'Plan')}
      description={t('pricing-general-hint', 'Its name, whether it is on, and what it does.')}
    >
      <FieldGrid>
        <TextSetting control={control} name="name" label={t('name', 'Name')} />
        <ChoiceSetting
          control={control}
          name="status"
          label={t('status', 'Status')}
          values={PLAN_STATUSES}
          labels={labels.status}
        />
      </FieldGrid>
      <Sentence />
    </SettingsSection>
  );
};
