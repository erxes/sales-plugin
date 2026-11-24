import {
  IconAdjustmentsHorizontal,
  IconCalendarTime,
  IconFlask,
  IconListCheck,
  IconMapPin,
  IconPackages,
  IconTags,
  IconUsers,
} from '@tabler/icons-react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { SettingsTab } from '~/components/SettingsTabs.tsx';
import type { PricingPlan } from '~/lib/types.ts';
import { AudienceSection } from './AudienceSection.tsx';
import { DiscountSection } from './DiscountSection.tsx';
import type { PLAN_FIELD_TABS, PlanDraft } from './draft.ts';
import { FixedPrices } from './FixedPrices.tsx';
import { PlanSection } from './PlanSection.tsx';
import { ProductsSection } from './ProductsSection.tsx';
import { RulesSection } from './RulesSection.tsx';
import { TryCard } from './TryCard.tsx';
import { WhenSection } from './WhenSection.tsx';
import { WhereSection } from './WhereSection.tsx';

type PlanTab = (typeof PLAN_FIELD_TABS)[keyof PlanDraft];

/** What acts at once on a plan: a fixed plan's prices, and trying a sale. */
const useActionTabs = ({
  form,
  plan,
  posId,
  canChange,
}: {
  form: UseFormReturn<PlanDraft>;
  plan?: PricingPlan;
  posId?: string | null;
  canChange: boolean;
}) => {
  const { t } = useTranslation('sales');

  const tryIt: SettingsTab<'fixed' | 'try'> = {
    value: 'try',
    label: t('try-it', 'Try it'),
    icon: IconFlask,
    content: <TryCard form={form} planId={plan?.id} posId={posId} />,
  };

  if (plan?.type !== 'fixed') return [tryIt];

  const fixed: SettingsTab<'fixed' | 'try'> = {
    value: 'fixed',
    label: t('fixed-prices', 'Fixed prices'),
    icon: IconTags,
    content: <FixedPrices planId={plan.id} canChange={canChange} />,
  };

  return [fixed, tryIt];
};

/** The plan's tabs, in the order one is set up, then what acts at once. */
export const usePlanTabs = (props: Parameters<typeof useActionTabs>[0]) => {
  const { t } = useTranslation('sales');

  const tabs: [SettingsTab<PlanTab>, ...SettingsTab<PlanTab>[]] = [
    {
      value: 'plan',
      label: t('pricing-general', 'Plan'),
      icon: IconAdjustmentsHorizontal,
      content: (
        <>
          <PlanSection />
          <DiscountSection saved={Boolean(props.plan)} />
        </>
      ),
    },
    {
      value: 'products',
      label: t('products', 'Products'),
      icon: IconPackages,
      content: <ProductsSection />,
    },
    {
      value: 'where',
      label: t('pricing-where', 'Where'),
      icon: IconMapPin,
      content: <WhereSection />,
    },
    { value: 'who', label: t('who', 'Who'), icon: IconUsers, content: <AudienceSection /> },
    {
      value: 'rules',
      label: t('only-when', 'Only when'),
      icon: IconListCheck,
      content: <RulesSection />,
    },
    { value: 'when', label: t('when', 'When'), icon: IconCalendarTime, content: <WhenSection /> },
  ];

  return { tabs, actions: useActionTabs(props) };
};
