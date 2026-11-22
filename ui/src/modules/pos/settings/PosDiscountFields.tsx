import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { NumberSetting, SwitchSetting } from '~/components/SettingsFields.tsx';
import type { PosValues } from './posDraft.ts';

/** Whether admins or cashiers may type a discount on the till, and up to what percent. */
const StaffDiscount = ({ staff }: { staff: 'admins' | 'cashiers' }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const on = useWatch({ control, name: `permissionConfig.${staff}.directDiscount` });

  return (
    <>
      <SwitchSetting
        control={control}
        name={`permissionConfig.${staff}.directDiscount`}
        label={
          staff === 'admins'
            ? t('pos-admin-discount', 'Admins give discounts on the till')
            : t('pos-cashier-discount', 'Cashiers give discounts on the till')
        }
      />
      {on && (
        <NumberSetting
          control={control}
          name={`permissionConfig.${staff}.directDiscountLimit`}
          blank="undefined"
          min={0}
          max={100}
          step="any"
          unit="%"
          label={t('pos-discount-limit', 'Up to')}
        />
      )}
    </>
  );
};

export const PosDiscountFields = () => (
  <>
    <StaffDiscount staff="admins" />
    <StaffDiscount staff="cashiers" />
  </>
);
