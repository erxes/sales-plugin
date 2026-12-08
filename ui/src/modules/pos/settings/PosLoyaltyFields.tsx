import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { FieldGrid, SettingField, SwitchSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useOrgCurrency } from '~/lib/people.ts';
import { useCampaignOptions } from '@/loyalty/scores/labels.ts';
import { BandsEditor } from '@/loyalty/scores/settings/BandsEditor.tsx';
import { NoProgramHint, setsTiers, useProgramOptions } from '@/loyalty/programs.tsx';
import type { PosValues } from './posDraft.ts';

/**
 * The programme and amount bands a paid order sets the buyer's tier by: one of core's programmes
 * whose tiers have no minimum points, so sales sets them.
 */
const TierFields = ({ programId }: { programId: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const programs = useProgramOptions(setsTiers);
  const currency = useOrgCurrency() ?? '';

  return (
    <>
      <FieldGrid>
        <SettingField
          control={control}
          name="earnTier.programId"
          label={t('program', 'Programme')}
          description={programs.none ? <NoProgramHint tiers /> : undefined}
        >
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('program', 'Programme')}
              loading={programs.loading}
              disabled={programs.none}
              options={programs.options}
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
            programId={programId}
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
  const programs = useProgramOptions(setsTiers).options;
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
            on ? { programId: programs[0]?.value ?? '', bands: [], onlyUpgrade: true } : null,
        }}
      />
      {earnTier && <TierFields programId={earnTier.programId} />}
    </SettingsSection>
  );
};
