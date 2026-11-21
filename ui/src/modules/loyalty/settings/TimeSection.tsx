import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ChoiceSetting, NumberSetting, SettingRows } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useDates } from '~/lib/format.ts';
import type { LoyaltyWallet, WalletPreview } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { tierNameOf, useLoyaltyLabels, usePoints } from '@/loyalty/labels.ts';
import type { WalletDraft } from './walletDraft.ts';

/** The settings as dates, and what the next reset does to today's accounts. */
const Preview = ({ preview, wallet }: { preview: WalletPreview; wallet?: LoyaltyWallet }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();
  const formatPoints = usePoints();
  const impact = preview.impact;

  const lines = [
    preview.nextReset &&
      t('preview-next-reset', 'Next reset: {{date}} ({{zone}}).', {
        date: dates.dateTime(preview.nextReset),
        zone: preview.timeZone,
      }),
    preview.earnedNowExpiresAt &&
      t('preview-expires', 'Points earned now expire on {{date}}.', {
        date: dates.dateTime(preview.earnedNowExpiresAt),
      }),
    preview.pendingUntil &&
      t('preview-pending', 'A purchase now can be spent from {{date}}.', {
        date: dates.dateTime(preview.pendingUntil),
      }),
    preview.noEarnFrom &&
      t(
        'preview-no-earn',
        'Purchases from {{date}} earn nothing: they could be spent only after the reset.',
        {
          date: dates.dateTime(preview.noEarnFrom),
        },
      ),
    impact &&
      t(
        'preview-impact',
        'The reset would clear {{cleared}} points and keep {{kept}} on {{count}} accounts.',
        {
          cleared: formatPoints(impact.pointsCleared),
          kept: formatPoints(impact.pointsKept),
          count: impact.accounts,
        },
      ),
    ...(impact?.tierChanges ?? []).map((change) =>
      t('preview-tier-change', '{{count}} accounts move from {{from}} to {{to}}.', {
        count: change.accounts,
        from: tierNameOf(wallet, change.from),
        to: tierNameOf(wallet, change.to),
      }),
    ),
    impact?.sampled &&
      t('preview-sampled', 'Counted from the first {{count}} of {{total}} accounts.', {
        count: impact.accounts,
        total: impact.total,
      }),
  ].filter(Boolean);

  if (!lines.length) return null;

  return (
    <ul className="flex flex-col gap-1 rounded-md bg-muted p-3 text-sm">
      {lines.map((line) => (
        <li key={String(line)}>{line}</li>
      ))}
    </ul>
  );
};

/** The reset, what it does to tiers, expiry and the wait, one row each. */
const TimeRows = ({ tiers, measured }: { tiers: number; measured: boolean }) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const { control } = useFormContext<WalletDraft>();
  const [resetPeriod, expiryMode] = useWatch({ control, name: ['resetPeriod', 'expiryMode'] });

  return (
    <SettingRows>
      <ChoiceSetting
        control={control}
        name="resetPeriod"
        label={t('reset', 'Reset')}
        description={t('reset-hint', 'When every balance starts again from zero.')}
        choices={labels.resetPeriod}
        row
      />
      {resetPeriod !== 'never' && tiers > 0 && !measured && (
        <ChoiceSetting
          control={control}
          name="resetTierTo"
          label={t('tiers-at-reset', 'Tiers at a reset')}
          choices={labels.tierReset}
          row
        />
      )}
      <ChoiceSetting
        control={control}
        name="expiryMode"
        label={t('expiry', 'Expiry')}
        description={t('expiry-hint', 'When points that weren’t spent run out.')}
        choices={labels.expiryMode}
        row
      />
      {expiryMode === 'rolling' && (
        <NumberSetting
          control={control}
          name="expiryMonths"
          label={t('expiry-months', 'Months until points expire')}
          unit={t('months-unit', 'months')}
          min={1}
          max={120}
          row
        />
      )}
      <NumberSetting
        control={control}
        name="pendingDays"
        label={t('pending-days', 'Days a purchase’s points wait')}
        description={t(
          'pending-days-hint',
          'Room for a return before the points can be spent. 0 for none.',
        )}
        unit={t('days-unit', 'days')}
        min={0}
        max={3650}
        row
      />
    </SettingRows>
  );
};

/** When points reset, expire and become spendable, with what that means in dates. */
export const TimeSection = ({ wallet }: { wallet?: LoyaltyWallet }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();

  const [resetPeriod, resetTierTo, expiryMode, expiryMonths, pendingDays, tiers] = useWatch({
    control,
    name: ['resetPeriod', 'resetTierTo', 'expiryMode', 'expiryMonths', 'pendingDays', 'tiers'],
  });

  // Tiers that follow purchases stay at a reset (`walletInputOf`).
  const measured = useWatch({ control, name: 'tierMeasure' }) !== null;

  const preview = useQuery({
    ...orpc.loyaltyWallets.preview.queryOptions({
      input: {
        walletId: wallet?.id,
        resetPeriod,
        resetTierTo: measured ? 'keep' : resetTierTo,
        expiryMode,
        expiryMonths: expiryMode === 'rolling' ? expiryMonths : null,
        pendingDays: pendingDays ?? 0,
      },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });

  return (
    <SettingsSection
      title={t('time', 'Time')}
      description={t(
        'wallet-time-hint',
        'When balances reset, when points expire and how long a purchase’s points wait.',
      )}
    >
      <TimeRows tiers={tiers.length} measured={measured} />
      {preview.data && <Preview preview={preview.data} wallet={wallet} />}
    </SettingsSection>
  );
};
