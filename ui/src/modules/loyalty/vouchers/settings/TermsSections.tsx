import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { FieldGrid, NumberSetting, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { RestrictionFields } from '@/loyalty/RestrictionFields.tsx';
import { useWalletOptions } from '@/loyalty/scores/labels.ts';
import {
  OWNER_LIMIT_PERIODS,
  useVoucherLabels,
  VALIDITY_UNITS,
} from '@/loyalty/vouchers/labels.ts';
import type { CampaignDraft } from './campaignDraft.ts';
import { ChoiceField } from './CampaignSections.tsx';

// The campaign's terms: the sales its vouchers work on, how many one owner gets, how long each
// works, and what one costs in points.

/** The sales a discount voucher works on; a bonus voucher gives its product on any of them. */
export const RestrictionsSection = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const voucherType = useWatch({ control, name: 'voucherType' });

  if (voucherType === 'bonus') return null;

  return (
    <SettingsSection
      title={t('restrictions', 'Restrictions')}
      description={t(
        'voucher-restrictions-hint',
        'The sales a voucher works on, and the products its discount covers. Empty: every product.',
      )}
    >
      <RestrictionFields currency={currency} />
    </SettingsSection>
  );
};

/** How many vouchers one owner may get, and over what period. */
export const LimitsSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useVoucherLabels();
  const ownerLimit = useWatch({ control, name: 'ownerLimit' });

  return (
    <SettingsSection
      title={t('voucher-limits', 'Limits')}
      description={t(
        'voucher-limits-hint',
        'How many vouchers one customer, company or team member may get from the campaign.',
      )}
    >
      <FieldGrid>
        <NumberSetting
          control={control}
          name="ownerLimit"
          label={t('voucher-owner-limit', 'Vouchers per owner')}
          description={t(
            'voucher-owner-limit-hint',
            'Empty: no limit. Cancelled ones don’t count.',
          )}
          min={1}
        />
        <ChoiceField
          name="ownerLimitPeriod"
          label={t('voucher-owner-limit-period', 'Counted')}
          disabled={ownerLimit === null}
          options={OWNER_LIMIT_PERIODS.map((value) => ({
            value,
            label: labels.ownerLimitPeriod[value],
          }))}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

/** How long each voucher works from when it is given, or the campaign's dates. */
export const ValiditySection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useVoucherLabels();
  const validityCount = useWatch({ control, name: 'validityCount' });

  return (
    <SettingsSection
      title={t('voucher-validity', 'Validity')}
      description={t(
        'voucher-validity-hint',
        'How long each voucher works once given. No voucher works past the campaign’s last day of use.',
      )}
    >
      <FieldGrid>
        <NumberSetting
          control={control}
          name="validityCount"
          label={t('voucher-works-for', 'Each voucher works for')}
          description={t(
            'voucher-works-for-hint',
            'From when it is given. Empty: until the campaign ends.',
          )}
          min={1}
        />
        <ChoiceField
          name="validityUnit"
          label={t('voucher-validity-unit', 'Unit')}
          disabled={validityCount === null}
          options={VALIDITY_UNITS.map((value) => ({ value, label: labels.validityUnit[value] }))}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

/** The points an owner pays for one voucher, and the wallet they come from. */
export const BuySection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const buyScore = useWatch({ control, name: 'buyScore' });
  const wallets = useWalletOptions();

  return (
    <SettingsSection
      title={t('voucher-buy', 'Buying with points')}
      description={t(
        'voucher-buy-hint',
        'Owners may buy its vouchers: the points leave their wallet as the voucher is given.',
      )}
    >
      <FieldGrid>
        <NumberSetting
          control={control}
          name="buyScore"
          label={t('buy-score', 'Price in points')}
          description={t('voucher-buy-score-hint', 'Empty: its vouchers aren’t for sale.')}
          min={0}
        />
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
      </FieldGrid>
    </SettingsSection>
  );
};
