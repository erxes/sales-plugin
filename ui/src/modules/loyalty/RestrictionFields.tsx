import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { FieldGrid, NumberSetting, SettingField } from '~/components/SettingsFields.tsx';
import type { RestrictionsDraft } from './restrictionsDraft.ts';

/**
 * The spends a sale must be within and the products a discount covers, in a coupon or voucher
 * campaign's form; the page's card says what they restrict.
 */
export const RestrictionFields = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RestrictionsDraft>();

  return (
    <>
      <FieldGrid>
        <NumberSetting
          control={control}
          name="minimumSpend"
          label={`${t('minimum-spend', 'Minimum spend')} (${currency})`}
          min={0}
          step="any"
        />
        <NumberSetting
          control={control}
          name="maximumSpend"
          label={`${t('maximum-spend', 'Maximum spend')} (${currency})`}
          min={0}
          step="any"
        />
      </FieldGrid>
      <SettingField control={control} name="scope">
        {(field) => (
          <ScopeFields
            value={field.value}
            onChange={(patch) => field.onChange({ ...field.value, ...patch })}
          />
        )}
      </SettingField>
    </>
  );
};
