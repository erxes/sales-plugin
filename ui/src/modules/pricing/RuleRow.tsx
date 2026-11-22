import { IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import { NumberSetting, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { Rounding } from './DiscountSection.tsx';
import type { PlanDraft } from './draft.ts';
import { ChoiceSetting, MoneyInput } from './fields.tsx';
import { EXPIRY_TYPES, RULE_DISCOUNT_TYPES, RULE_TYPES, usePricingLabels } from './labels.ts';

export type RuleList = 'priceRules' | 'quantityRules' | 'expiryRules' | 'conditionRules';

/** When the rule holds: a total, a quantity, an age, or a product condition. */
const Threshold = ({ list, index }: { list: RuleList; index: number }) => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();

  if (list === 'conditionRules') {
    return (
      <div className="sm:col-span-2">
        <TextSetting
          control={control}
          name={`conditionRules.${index}.conditionCode`}
          label={t('sold-as-condition', 'Sold under the condition code')}
        />
      </div>
    );
  }

  return (
    <>
      {list === 'expiryRules' ? (
        <ChoiceSetting
          control={control}
          name={`expiryRules.${index}.type`}
          label={t('older-than', 'Older than')}
          values={EXPIRY_TYPES}
          labels={labels.expiry}
        />
      ) : (
        <ChoiceSetting
          control={control}
          name={`${list}.${index}.type`}
          label={
            list === 'priceRules'
              ? t('total-is', 'The total is')
              : t('quantity-is', 'The quantity is')
          }
          values={RULE_TYPES}
          labels={labels.threshold}
        />
      )}
      {list === 'priceRules' ? (
        <SettingField
          control={control}
          name={`priceRules.${index}.value`}
          label={t('amount', 'Amount')}
        >
          {(field) => <MoneyInput value={field.value} onChange={field.onChange} />}
        </SettingField>
      ) : (
        <NumberSetting
          control={control}
          name={`${list}.${index}.value`}
          blank="undefined"
          min={0}
          step={list === 'quantityRules' ? 'any' : 1}
          label={list === 'expiryRules' ? t('how-long', 'How long') : t('how-many', 'How many')}
        />
      )}
    </>
  );
};

/** What the rule gives once it holds, and its value. */
const Gives = ({ list, index }: { list: RuleList; index: number }) => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const type = useWatch({ control, name: `${list}.${index}.discountType` });

  return (
    <>
      <ChoiceSetting
        control={control}
        name={`${list}.${index}.discountType`}
        label={t('gives', 'Gives')}
        values={RULE_DISCOUNT_TYPES}
        labels={labels.ruleType}
      />
      {type === 'percentage' && (
        <NumberSetting
          control={control}
          name={`${list}.${index}.discountValue`}
          blank="undefined"
          min={0}
          max={100}
          step="any"
          unit="%"
          label={t('percent', 'Percent')}
        />
      )}
      {type === 'subtraction' && (
        <SettingField
          control={control}
          name={`${list}.${index}.discountValue`}
          label={t('amount-off', 'Amount off')}
        >
          {(field) => <MoneyInput value={field.value} onChange={field.onChange} />}
        </SettingField>
      )}
      {type === 'bonus' && (
        <SettingField
          control={control}
          name={`${list}.${index}.bonusProductId`}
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
    </>
  );
};

/** One rule: when it holds and what it gives, its rounding, and its remove button. */
export const RuleRow = ({
  list,
  index,
  onRemove,
}: {
  list: RuleList;
  index: number;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const type = useWatch({ control, name: `${list}.${index}.discountType` });

  return (
    <div className="flex items-start gap-2 rounded-md border p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Threshold list={list} index={index} />
          <Gives list={list} index={index} />
        </div>
        {(type === 'percentage' || type === 'subtraction') && (
          <Rounding
            type={`${list}.${index}.priceAdjustType`}
            factor={`${list}.${index}.priceAdjustFactor`}
          />
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove', 'Remove')}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </div>
  );
};
