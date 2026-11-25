import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductSelect } from '~/components/catalogPickers.tsx';
import { MultiPicker } from '~/components/Picker.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { isOrderType, ORDER_TYPES, useOrderTypeLabels } from '@/pos/labels.ts';
import type { PosValues } from './posDraft.ts';

const usePosForm = () => useFormContext<PosValues>();

/** Name, who works the till, and whether it is a web shop. */
export const GeneralFields = () => {
  const { t } = useTranslation('sales');
  const { control } = usePosForm();
  const isOnline = useWatch({ control, name: 'isOnline' });

  return (
    <SettingsSection
      title={t('general', 'General')}
      description={t('pos-general-hint', 'What the POS is called and who works it.')}
    >
      <FieldGrid>
        <TextSetting control={control} name="name" label={t('name', 'Name')} />
        {isOnline && (
          <TextSetting
            control={control}
            name="pdomain"
            blank="null"
            label={t('pos-domain', 'Web address')}
          />
        )}
      </FieldGrid>
      <TextSetting
        control={control}
        name="description"
        blank="null"
        multiline
        label={t('description', 'Description')}
      />
      <SwitchSetting
        control={control}
        name="isOnline"
        label={t('pos-online', 'Online')}
        description={t('pos-online-hint', 'A web shop or QR menu, not a till')}
      />
      <FieldGrid>
        <SettingField control={control} name="adminIds" label={t('pos-admins', 'Admins')}>
          {(field) => (
            <MembersPicker
              variant="outline"
              className="w-full"
              label={t('pos-admins', 'Admins')}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <SettingField control={control} name="cashierIds" label={t('pos-cashiers', 'Cashiers')}>
          {(field) => (
            <MembersPicker
              variant="outline"
              className="w-full"
              label={t('pos-cashiers', 'Cashiers')}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      </FieldGrid>
    </SettingsSection>
  );
};

/** Order numbers, order types and the till's lock. */
const OrderFields = () => {
  const { t } = useTranslation('sales');
  const { control } = usePosForm();
  const types = useOrderTypeLabels();

  return (
    <FieldGrid>
      <TextSetting
        control={control}
        name="beginNumber"
        blank="null"
        label={t('pos-begin-number', "A day's first order number")}
      />
      <NumberSetting
        control={control}
        name="maxSkipNumber"
        min={0}
        step={1}
        label={t('pos-max-skip', 'Numbers it may skip')}
      />
      <SettingField control={control} name="allowTypes" label={t('pos-order-types', 'Order types')}>
        {(field) => (
          <MultiPicker
            variant="outline"
            className="w-full"
            label={t('pos-order-types', 'Order types')}
            placeholder={t('all-types', 'All types')}
            values={field.value ?? []}
            onChange={(values) => field.onChange(values.filter(isOrderType))}
            options={ORDER_TYPES.map((type) => ({ value: type, label: types[type] }))}
          />
        )}
      </SettingField>
      <TextSetting
        control={control}
        name="orderPassword"
        type="password"
        blank="null"
        label={t('pos-password', 'Password for protected actions')}
      />
    </FieldGrid>
  );
};

/** The service charge and the menu the till opens on. */
const ChargeFields = () => {
  const { t } = useTranslation('sales');
  const { control } = usePosForm();

  return (
    <FieldGrid>
      <NumberSetting
        control={control}
        name="serviceChargePercent"
        blank="undefined"
        min={0}
        max={100}
        step="any"
        label={t('pos-service-charge', 'Service charge, %')}
      />
      <SettingField
        control={control}
        name="serviceChargeProductId"
        label={t('pos-service-product', 'Service charge product')}
      >
        {(field) => (
          <ProductSelect
            className="w-full"
            label={t('pos-service-product', 'Service charge product')}
            empty={t('none', 'None')}
            value={field.value ?? null}
            onChange={field.onChange}
          />
        )}
      </SettingField>
      <SettingField
        control={control}
        name="initialCategoryIds"
        label={t('pos-initial-categories', 'Categories the till opens on')}
      >
        {(field) => (
          <CategoriesPicker
            className="w-full"
            label={t('pos-initial-categories', 'Categories the till opens on')}
            empty={t('all-categories', 'All categories')}
            value={field.value ?? []}
            onChange={field.onChange}
          />
        )}
      </SettingField>
    </FieldGrid>
  );
};

export const TillFields = () => {
  const { t } = useTranslation('sales');

  return (
    <SettingsSection
      title={t('pos-till', 'Till')}
      description={t('pos-till-hint', 'Order numbers, order types and the service charge.')}
    >
      <OrderFields />
      <ChargeFields />
    </SettingsSection>
  );
};

/** Refusing to sell what is out of stock, and the categories sold without it. */
const StockCheckFields = () => {
  const { t } = useTranslation('sales');
  const { control } = usePosForm();
  const checkRemainder = useWatch({ control, name: 'checkRemainder' });

  return (
    <>
      <SwitchSetting
        control={control}
        name="checkRemainder"
        label={t('pos-check-remainder', 'Refuse to sell what is out of stock')}
        description={t(
          'pos-check-remainder-hint',
          'With a branch, the stock is the online store’s at that branch.',
        )}
      />
      {checkRemainder && (
        <FieldGrid>
          <SettingField
            control={control}
            name="checkExcludeCategoryIds"
            label={t('pos-check-exclude', 'Sell these categories without stock')}
          >
            {(field) => (
              <CategoriesPicker
                className="w-full"
                label={t('pos-check-exclude', 'Sell these categories without stock')}
                empty={t('no-categories', 'No categories')}
                value={field.value ?? []}
                onChange={field.onChange}
              />
            )}
          </SettingField>
        </FieldGrid>
      )}
    </>
  );
};

/** Stock checks, whole quantities and eBarimt receipts. */
export const RuleFields = () => {
  const { t } = useTranslation('sales');
  const { control } = usePosForm();

  return (
    <SettingsSection
      title={t('pos-rules', 'Selling rules')}
      description={t('pos-rules-hint', 'Stock, quantities and receipts.')}
    >
      <SwitchSetting
        control={control}
        name="showRemainder"
        label={t('pos-show-remainder', 'Show stock on the till')}
      />
      <StockCheckFields />
      <SwitchSetting
        control={control}
        name="saveRemainder"
        label={t('pos-save-remainder', 'Keep stock counts from the till')}
      />
      <SwitchSetting
        control={control}
        name="banFractions"
        label={t('pos-ban-fractions', 'Whole quantities only')}
      />
      <SwitchSetting
        control={control}
        name="issueEbarimt"
        label={t('pos-issue-ebarimt', 'Issue an eBarimt receipt for each paid order')}
        description={t(
          'pos-ebarimt-hint',
          'Receipts go out with the organisation’s eBarimt settings, which must be turned on.',
        )}
      />
      <SwitchSetting
        control={control}
        name="acceptCoupons"
        label={t('pos-accept-coupons', 'Accept loyalty coupons')}
        description={t(
          'pos-accept-coupons-hint',
          'The cashier can type a coupon code; its discount comes off the order and it is used once the order is paid.',
        )}
      />
      <SwitchSetting
        control={control}
        name="acceptVouchers"
        label={t('voucher-pos-accept', 'Accept loyalty vouchers')}
        description={t(
          'voucher-pos-accept-hint',
          'The cashier can pick one of the buyer’s vouchers and the buyer’s free units come off by themselves; vouchers are used once the order is paid.',
        )}
      />
    </SettingsSection>
  );
};
