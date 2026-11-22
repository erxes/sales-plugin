import { DateField } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { fromIsoDay, isoDayOf } from '~/lib/format.ts';
import { CAMPAIGN_STATUSES, COUPON_KINDS, useCouponLabels } from '@/loyalty/coupons/labels.ts';
import { useWalletOptions } from '@/loyalty/scores/labels.ts';
import type { CampaignDraft } from './campaignDraft.ts';

/** A day of the campaign, picked from a calendar. */
const DaySetting = ({
  name,
  label,
  description,
}: {
  name: 'startDate' | 'endDate' | 'finishDateOfUse';
  label: string;
  description?: string;
}) => {
  const { control } = useFormContext<CampaignDraft>();

  return (
    <SettingField control={control} name={name} label={label} description={description}>
      {(field) => (
        <DateField
          aria-label={label}
          placeholder={label}
          value={isoDayOf(field.value)}
          onSave={(day) => field.onChange(fromIsoDay(day))}
        />
      )}
    </SettingField>
  );
};

export const CampaignSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useCouponLabels();

  return (
    <SettingsSection
      title={t('campaign', 'Campaign')}
      description={t('coupon-campaign-hint', 'What the campaign is called and when it runs.')}
    >
      <FieldGrid>
        <TextSetting control={control} name="title" label={t('title', 'Title')} />
        <SettingField control={control} name="status" label={t('status', 'Status')}>
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('status', 'Status')}
              options={CAMPAIGN_STATUSES.map((value) => ({
                value,
                label: labels.campaignStatus[value],
              }))}
              value={field.value}
              onChange={(value) => value && field.onChange(value)}
            />
          )}
        </SettingField>
      </FieldGrid>
      <TextSetting
        control={control}
        name="description"
        label={t('description', 'Description')}
        multiline
      />
      <FieldGrid columns={3}>
        <DaySetting name="startDate" label={t('start-date', 'Start date')} />
        <DaySetting name="endDate" label={t('end-date', 'End date')} />
        <DaySetting
          name="finishDateOfUse"
          label={t('finish-date-of-use', 'Codes work until')}
          description={t('finish-date-of-use-hint', 'Empty: until the end date.')}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

export const DiscountSection = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useCouponLabels();
  const [kind, buyScore] = useWatch({ control, name: ['kind', 'buyScore'] });
  const wallets = useWalletOptions();

  return (
    <SettingsSection
      title={t('discount', 'Discount')}
      description={t('coupon-discount-hint', 'What a code takes off the sale.')}
    >
      <FieldGrid columns={3}>
        <SettingField control={control} name="kind" label={t('kind', 'Kind')}>
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('kind', 'Kind')}
              options={COUPON_KINDS.map((value) => ({ value, label: labels.kind[value] }))}
              value={field.value}
              onChange={(value) => value && field.onChange(value)}
            />
          )}
        </SettingField>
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
        <NumberSetting
          control={control}
          name="buyScore"
          label={t('buy-score', 'Price in points')}
          description={t('buy-score-hint', 'Empty: customers can’t buy its codes with points.')}
          min={0}
        />
      </FieldGrid>
      {buyScore !== null && (
        <SettingField
          control={control}
          name="buyWalletId"
          label={t('buy-wallet', 'Paid from wallet')}
        >
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('buy-wallet', 'Paid from wallet')}
              options={wallets}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      )}
    </SettingsSection>
  );
};

export const RestrictionsSection = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();

  return (
    <SettingsSection
      title={t('restrictions', 'Restrictions')}
      description={t(
        'coupon-restrictions-hint',
        'The sales a code works on, and the products its discount covers. Empty: every product.',
      )}
    >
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
    </SettingsSection>
  );
};
