import { Form, Select, useFormat } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  SwitchSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PlanDraft } from './draft.ts';
import { ChoiceSetting, ChoiceTiles, MoneyInput } from './fields.tsx';
import { ADJUST_FACTORS, PLAN_TYPES, PRICE_ADJUST_TYPES, usePricingLabels } from './labels.ts';
import type { RuleList } from './RuleRow.tsx';

type AdjustName = 'priceAdjustType' | `${RuleList}.${number}.priceAdjustType`;

type FactorName = 'priceAdjustFactor' | `${RuleList}.${number}.priceAdjustFactor`;

/** Whether the price after the discount rounds, which way, and to how many whole units. */
export const Rounding = ({ type, factor }: { type: AdjustName; factor: FactorName }) => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const { number } = useFormat();
  const adjust = useWatch({ control, name: type });

  return (
    <div className="flex flex-col gap-3">
      <SwitchSetting
        control={control}
        name={type}
        label={t('price-adjust', 'Round the price')}
        description={t('price-adjust-hint', 'After the discount, so prices end in round numbers.')}
        toggle={{ isOn: (value) => value !== 'none', valueOf: (on) => (on ? 'round' : 'none') }}
      />
      {adjust !== 'none' && (
        <FieldGrid>
          <ChoiceSetting
            control={control}
            name={type}
            label={t('rounding', 'Rounding')}
            values={PRICE_ADJUST_TYPES}
            labels={labels.adjust}
          />
          <SettingField
            control={control}
            name={factor}
            label={t('to-nearest', 'To the nearest')}
            controlInside
          >
            {(field) => (
              <Select
                value={String(field.value)}
                onValueChange={(next) => field.onChange(Number(next))}
              >
                <Form.Control>
                  <Select.Trigger className="h-8">
                    <Select.Value />
                  </Select.Trigger>
                </Form.Control>
                <Select.Content>
                  {ADJUST_FACTORS.map((each) => (
                    <Select.Item key={each} value={String(each)}>
                      {number(10 ** each)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            )}
          </SettingField>
        </FieldGrid>
      )}
    </div>
  );
};

/** The plan's own value: a percent, an amount, or the product it gives. */
const Value = ({ saved }: { saved: boolean }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const type = useWatch({ control, name: 'type' });

  switch (type) {
    case 'percentage':
      return (
        <FieldGrid>
          <NumberSetting
            control={control}
            name="value"
            blank="undefined"
            min={0}
            max={100}
            step="any"
            unit="%"
            label={t('percent', 'Percent')}
          />
        </FieldGrid>
      );
    case 'subtraction':
      return (
        <FieldGrid>
          <SettingField control={control} name="value" label={t('amount-off', 'Amount off')}>
            {(field) => <MoneyInput value={field.value} onChange={field.onChange} />}
          </SettingField>
        </FieldGrid>
      );
    case 'bonus':
      return (
        <FieldGrid>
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
        </FieldGrid>
      );
    case 'fixed':
      return (
        <p className="text-sm text-muted-foreground">
          {saved
            ? t('fixed-below', "Set each product's price under Fixed prices, below.")
            : t('fixed-after-save', "Save the plan, then set each product's price on this page.")}
        </p>
      );
    case 'default':
      return null;
  }
};

/** What the plan gives: its discount, and how the price rounds after it. */
export const DiscountSection = ({ saved }: { saved: boolean }) => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const type = useWatch({ control, name: 'type' });

  return (
    <SettingsSection
      title={t('discount', 'Discount')}
      description={t('plan-discount-hint', 'What the plan gives on each product it prices.')}
    >
      <SettingField control={control} name="type">
        {(field) => (
          <ChoiceTiles
            value={field.value}
            onChange={field.onChange}
            values={PLAN_TYPES}
            labels={labels.type}
            hints={labels.typeHint}
          />
        )}
      </SettingField>
      <Value saved={saved} />
      {type !== 'bonus' && type !== 'default' && (
        <Rounding type="priceAdjustType" factor="priceAdjustFactor" />
      )}
    </SettingsSection>
  );
};
