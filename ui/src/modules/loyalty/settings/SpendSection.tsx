import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { NumberSetting, SettingRows } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { WalletDraft } from './walletDraft.ts';

/**
 * Paying with the wallet's points, the same on deals and POS orders: the balance needed first,
 * the most of a sale points may pay, and the step they are spent in. A pipeline or POS offers
 * the wallet under its payments.
 */
export const SpendSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();
  const points = t('points-unit', 'points');

  return (
    <SettingsSection
      title={t('paying-with-points', 'Paying with points')}
      description={t(
        'paying-with-points-hint-plain',
        'Add the wallet to a pipeline’s or POS’s payments to take it.',
      )}
    >
      <SettingRows>
        <NumberSetting
          control={control}
          name="spendRules.minBalance"
          label={t('min-balance', 'Least balance to pay')}
          description={t('min-balance-hint', 'Points start paying once the balance reaches it.')}
          placeholder={t('no-minimum', 'No minimum')}
          unit={points}
          min={0}
          step="any"
          row
        />
        <NumberSetting
          control={control}
          name="spendRules.maxShare"
          label={t('max-share-of-sale', 'Most of a sale')}
          description={t('max-share-hint', 'The share of a sale points may pay.')}
          placeholder="100"
          unit="%"
          min={0}
          max={100}
          step="any"
          row
        />
        <NumberSetting
          control={control}
          name="spendRules.step"
          label={t('spend-step-in', 'In steps of')}
          description={t('spend-step-hint', 'Points are spent in whole multiples of it.')}
          placeholder={t('any-amount', 'Any amount')}
          unit={points}
          min={0}
          step="any"
          row
        />
      </SettingRows>
    </SettingsSection>
  );
};
