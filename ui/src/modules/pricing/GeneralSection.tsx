import { DateField } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { fromIsoDay, isoDayOf } from '~/lib/format.ts';
import type { PlanDraft } from './draft.ts';
import { ChoiceSetting, MoneyInput } from './fields.tsx';
import {
  PLAN_STATUSES,
  PLAN_TYPES,
  PRICE_ADJUST_TYPES,
  PRIORITIES,
  usePricingLabels,
} from './labels.ts';

/** The plan's own discount: a percent, an amount, a bonus product, and how the price rounds. */
const DiscountFields = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const type = useWatch({ control, name: 'type' });
  const adjust = useWatch({ control, name: 'priceAdjustType' });

  return (
    <FieldGrid>
      <ChoiceSetting
        control={control}
        name="type"
        label={t('discount', 'Discount')}
        values={PLAN_TYPES}
        labels={labels.type}
      />
      {type === 'percentage' && (
        <NumberSetting
          control={control}
          name="value"
          blank="undefined"
          min={0}
          max={100}
          step="any"
          label={t('percent', 'Percent')}
        />
      )}
      {type === 'subtraction' && (
        <SettingField control={control} name="value" label={t('amount-off', 'Amount off')}>
          {(field) => <MoneyInput value={field.value} onChange={field.onChange} />}
        </SettingField>
      )}
      {type === 'bonus' && (
        <SettingField
          control={control}
          name="bonusProductId"
          label={t('bonus-product', 'Bonus product')}
          controlInside
        >
          {(field) => (
            <ProductSelect
              label={t('bonus-product', 'Bonus product')}
              empty={t('no-product', 'No product')}
              className="w-full"
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      )}
      <ChoiceSetting
        control={control}
        name="priceAdjustType"
        label={t('price-adjust', 'Round the price')}
        values={PRICE_ADJUST_TYPES}
        labels={labels.adjust}
      />
      {adjust !== 'none' && (
        <NumberSetting
          control={control}
          name="priceAdjustFactor"
          blank="undefined"
          min={0}
          max={9}
          label={t('price-adjust-factor', 'To 10 to the power of')}
          description={t('price-adjust-factor-hint', '2 rounds to hundreds of whole units.')}
        />
      )}
    </FieldGrid>
  );
};

/** Name, state, discount, priority and the dates the plan holds between. */
export const GeneralSection = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();

  return (
    <SettingsSection
      title={t('pricing-general', 'Plan')}
      description={t('pricing-general-hint', 'What the plan gives, and from when to when.')}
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
      <DiscountFields />
      <FieldGrid>
        <ChoiceSetting
          control={control}
          name="priority"
          label={t('priority', 'Priority')}
          values={PRIORITIES}
          labels={labels.priority}
        />
        <div />
        {(['startDate', 'endDate'] as const).map((name) => (
          <SettingField
            key={name}
            control={control}
            name={name}
            label={name === 'startDate' ? t('start-date', 'Start date') : t('end-date', 'End date')}
            controlInside
          >
            {(field) => (
              <DateField
                aria-label={name}
                placeholder={t('no-date', 'Any time')}
                value={isoDayOf(field.value)}
                onSave={(day) => field.onChange(fromIsoDay(day))}
              />
            )}
          </SettingField>
        ))}
      </FieldGrid>
    </SettingsSection>
  );
};
