import { amountStep, Form, fromAmountInput, Input, Select, toAmountInput } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, NumberSetting, SettingField } from '~/components/SettingsFields.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import { useMe } from '~/lib/me.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { PlacesDraft } from './placesDraft.ts';

/** The branch and department a matching line goes to. */
export const RulePlace = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const path = `places.${index}` as const;

  return (
    <FieldGrid>
      <SettingField control={control} name={`${path}.branchId`} label={t('branch', 'Branch')}>
        {(field) => (
          <TeamSelect
            kind="branch"
            variant="outline"
            className="w-full"
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </SettingField>
      <SettingField
        control={control}
        name={`${path}.departmentId`}
        label={t('department', 'Department')}
      >
        {(field) => (
          <TeamSelect
            kind="department"
            variant="outline"
            className="w-full"
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </SettingField>
    </FieldGrid>
  );
};

/** A unit price bound, typed in whole units of the organisation's currency; cleared, none. */
const PriceBound = ({
  index,
  name,
  label,
}: {
  index: number;
  name: 'moreThanPrice' | 'lessThanPrice';
  label: string;
}) => {
  const { control } = useFormContext<PlacesDraft>();
  const currency = useOrgCurrency() ?? 'MNT';

  return (
    <SettingField control={control} name={`places.${index}.${name}`} label={label}>
      {(field) => (
        <Input
          type="number"
          min={0}
          step={amountStep(currency)}
          name={field.name}
          ref={field.ref}
          onBlur={field.onBlur}
          value={field.value === null ? '' : toAmountInput(field.value, currency)}
          onChange={(event) =>
            field.onChange(
              event.target.value === '' ? null : fromAmountInput(event.target.value, currency),
            )
          }
        />
      )}
    </SettingField>
  );
};

/**
 * Whether a line must be less than a package or at least one; needs the package size field. The
 * select is no native control, so the read-only form's fieldset doesn't turn it off by itself.
 */
const Packages = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const packageField = useWatch({ control, name: 'packageField' });
  const canChange = useMe().can('pipeline.manage');

  return (
    <SettingField
      control={control}
      name={`places.${index}.packages`}
      label={t('packages', 'Packages')}
      description={
        packageField
          ? undefined
          : t('packages-needs-field', 'Pick the package size field on the Packages tab first.')
      }
      controlInside
    >
      {(field) => (
        <Select
          value={field.value ?? 'any'}
          disabled={!packageField || !canChange}
          onValueChange={(next) =>
            field.onChange(next === 'less' || next === 'at_least' ? next : null)
          }
        >
          <Form.Control>
            <Select.Trigger className="h-8">
              <Select.Value />
            </Select.Trigger>
          </Form.Control>
          <Select.Content>
            <Select.Item value="any">{t('packages-any', 'Any quantity')}</Select.Item>
            <Select.Item value="less">{t('packages-less', 'Less than a package')}</Select.Item>
            <Select.Item value="at_least">
              {t('packages-at-least', 'A package or more')}
            </Select.Item>
          </Select.Content>
        </Select>
      )}
    </SettingField>
  );
};

/** The quantity, unit price and packages a line must have; a blank box sets no limit. */
export const RuleLimits = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const path = `places.${index}` as const;

  return (
    <FieldGrid columns={3}>
      <NumberSetting
        control={control}
        name={`${path}.moreThanQuantity`}
        label={t('quantity-above', 'Quantity above')}
        min={0}
        step="any"
      />
      <NumberSetting
        control={control}
        name={`${path}.lessThanQuantity`}
        label={t('quantity-below', 'Quantity below')}
        min={0}
        step="any"
      />
      <Packages index={index} />
      <PriceBound index={index} name="moreThanPrice" label={t('price-above', 'Unit price above')} />
      <PriceBound index={index} name="lessThanPrice" label={t('price-below', 'Unit price below')} />
    </FieldGrid>
  );
};
