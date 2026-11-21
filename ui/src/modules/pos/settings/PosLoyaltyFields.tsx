import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { FieldGrid, SettingField, SwitchSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useOrgCurrency } from '~/lib/people.ts';
import { useCampaignOptions, useTierWalletOptions } from '@/loyalty/scores/labels.ts';
import { BandsEditor } from '@/loyalty/scores/settings/BandsEditor.tsx';
import type { PosValues } from './posDraft.ts';

/** The wallet and amount bands a paid order sets the buyer's tier by. */
const TierFields = ({ walletId }: { walletId: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const wallets = useTierWalletOptions();
  const currency = useOrgCurrency() ?? '';

  return (
    <>
      <FieldGrid>
        <SettingField control={control} name="earnTier.walletId" label={t('wallet', 'Wallet')}>
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('wallet', 'Wallet')}
              options={wallets}
              value={field.value}
              onChange={(value) => field.onChange(value ?? '')}
            />
          )}
        </SettingField>
        <SwitchSetting
          control={control}
          name="earnTier.onlyUpgrade"
          label={t('only-upgrade', 'Only move tiers up')}
          description={t('only-upgrade-hint', 'A customer whose tier would go down keeps it.')}
        />
      </FieldGrid>
      <SettingField
        control={control}
        name="earnTier.bands"
        label={t('tier-bands', 'Tiers by amount')}
      >
        {(field) => (
          <BandsEditor
            walletId={walletId}
            currency={currency}
            value={field.value ?? []}
            onChange={field.onChange}
          />
        )}
      </SettingField>
    </>
  );
};

/** What a paid order gives its buyer: a campaign's points, and a tier by the order's amount. */
export const PosLoyaltyFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const campaigns = useCampaignOptions();
  const wallets = useTierWalletOptions();
  const earnTier = useWatch({ control, name: 'earnTier' });

  return (
    <SettingsSection
      title={t('loyalty', 'Loyalty')}
      description={t(
        'pos-loyalty-hint',
        'What a paid order earns its buyer. A returned order gives it back.',
      )}
    >
      <SettingField
        control={control}
        name="earnCampaignId"
        label={t('earns-campaign', 'Earns points of')}
      >
        {(field) => (
          <Picker
            variant="outline"
            className="w-full"
            label={t('earns-campaign', 'Earns points of')}
            none={t('no-points', 'No points')}
            options={campaigns}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </SettingField>
      <SwitchSetting
        control={control}
        name="earnTier"
        label={t('pos-sets-tier', 'Set the buyer’s tier by the order’s amount')}
        toggle={{
          isOn: (value) => Boolean(value),
          valueOf: (on) =>
            on ? { walletId: wallets[0]?.value ?? '', bands: [], onlyUpgrade: true } : null,
        }}
      />
      {earnTier && <TierFields walletId={earnTier.walletId} />}
    </SettingsSection>
  );
};
