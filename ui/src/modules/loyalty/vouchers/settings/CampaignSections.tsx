import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import { Picker, type PickerOption } from '~/components/Picker.tsx';
import {
  DaySetting,
  FieldGrid,
  NumberSetting,
  SettingField,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { CAMPAIGN_STATUSES, COUPON_KINDS } from '@/loyalty/coupons/labels.ts';
import { useVoucherLabels, VOUCHER_TYPES } from '@/loyalty/vouchers/labels.ts';
import type { CampaignDraft } from './campaignDraft.ts';

/** One of a fixed set of values, picked from a list as the coupon campaign form picks them. */
export const ChoiceField = ({
  name,
  label,
  options,
  description,
  disabled,
}: {
  name: 'status' | 'voucherType' | 'kind' | 'ownerLimitPeriod' | 'validityUnit';
  label: string;
  options: PickerOption[];
  description?: string;
  disabled?: boolean;
}) => {
  const { control } = useFormContext<CampaignDraft>();

  return (
    <SettingField control={control} name={name} label={label} description={description}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={label}
          options={options}
          disabled={disabled}
          value={field.value}
          onChange={(value) => value && field.onChange(value)}
        />
      )}
    </SettingField>
  );
};

/** What the campaign is called and when it gives vouchers; an empty start or end is open. */
export const CampaignSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useVoucherLabels();

  return (
    <SettingsSection
      title={t('campaign', 'Campaign')}
      description={t(
        'voucher-campaign-hint',
        'What the campaign is called and when it gives vouchers.',
      )}
    >
      <FieldGrid>
        <TextSetting control={control} name="title" label={t('title', 'Title')} />
        <ChoiceField
          name="status"
          label={t('status', 'Status')}
          options={CAMPAIGN_STATUSES.map((value) => ({
            value,
            label: labels.campaignStatus[value],
          }))}
        />
      </FieldGrid>
      <TextSetting
        control={control}
        name="description"
        label={t('description', 'Description')}
        multiline
      />
      <FieldGrid columns={3}>
        <DaySetting
          control={control}
          name="startDate"
          label={t('start-date', 'Start date')}
          description={t('voucher-start-hint', 'Empty: from now.')}
        />
        <DaySetting
          control={control}
          name="endDate"
          last
          label={t('end-date', 'End date')}
          description={t('voucher-end-hint', 'Empty: until you stop it.')}
        />
        <DaySetting
          control={control}
          name="finishDateOfUse"
          last
          label={t('voucher-finish-date-of-use', 'Vouchers work until')}
          description={t(
            'voucher-finish-date-of-use-hint',
            'No voucher works after it, whatever its validity. Empty: no last day.',
          )}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

/** A discount's kind and how much it takes off. */
const DiscountFields = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useVoucherLabels();
  const kind = useWatch({ control, name: 'kind' });

  return (
    <>
      <ChoiceField
        name="kind"
        label={t('voucher-kind', 'Discount kind')}
        options={COUPON_KINDS.map((value) => ({ value, label: labels.kind[value] }))}
      />
      <NumberSetting
        control={control}
        name="value"
        label={
          kind === 'percent' ? t('percent', 'Percent') : `${t('amount', 'Amount')} (${currency})`
        }
        min={0}
        max={kind === 'percent' ? 100 : undefined}
        step="any"
      />
    </>
  );
};

/** The product a bonus voucher gives free, and how many units of it. */
const BonusFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();

  return (
    <>
      <SettingField
        control={control}
        name="bonusProductId"
        label={t('bonus-product', 'Bonus product')}
      >
        {(field) => (
          <ProductSelect
            label={t('bonus-product', 'Bonus product')}
            empty={t('voucher-pick-product', 'Pick a product')}
            className="w-full"
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </SettingField>
      <NumberSetting
        control={control}
        name="bonusCount"
        label={t('voucher-bonus-count', 'Free units')}
        min={1}
      />
    </>
  );
};

/** What each voucher gives; its type stays once the campaign has given a voucher. */
export const GivesSection = ({ currency, given }: { currency: string; given: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useVoucherLabels();
  const voucherType = useWatch({ control, name: 'voucherType' });

  const typeHint =
    given > 0
      ? t('voucher-type-kept', 'It has given {{count}} vouchers, so its type stays.', {
          count: given,
          defaultValue_one: 'It has given a voucher, so its type stays.',
        })
      : voucherType === 'discount'
        ? t('voucher-type-discount-hint', 'Picked on one sale, it takes its discount off once.')
        : t(
            'voucher-type-bonus-hint',
            'Its owner’s sales get the product free until the units run out.',
          );

  return (
    <SettingsSection
      title={t('voucher-gives', 'What it gives')}
      description={t('voucher-gives-hint', 'What each voucher of the campaign gives its owner.')}
    >
      <FieldGrid columns={3}>
        <ChoiceField
          name="voucherType"
          label={t('voucher-type', 'Voucher type')}
          description={typeHint}
          disabled={given > 0}
          options={VOUCHER_TYPES.map((value) => ({ value, label: labels.type[value] }))}
        />
        {voucherType === 'discount' ? <DiscountFields currency={currency} /> : <BonusFields />}
      </FieldGrid>
    </SettingsSection>
  );
};
