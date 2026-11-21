import { IconRefresh } from '@tabler/icons-react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Button, cn, Form, Select, Spinner, toast, useFormat } from 'erxes-ui';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useDebounce } from 'use-debounce';
import { DateField } from '~/components/pickers.tsx';
import {
  ChoiceSetting,
  NumberSetting,
  SettingField,
  SettingRows,
  SwitchSetting,
} from '~/components/SettingsFields.tsx';
import { useDates } from '~/lib/format.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { LoyaltyWallet, TierPreview } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useLoyaltyLabels } from '@/loyalty/labels.ts';
import { tiersInputOf, type WalletDraft } from './walletDraft.ts';

// Tiers that follow what members buy: what they count, over which window and from when (each
// tier's threshold sits on its row), what the settings would do today, and recalculating
// everyone on demand. Sales requalify their buyers; a window that moves does once a day.

type Measure = NonNullable<WalletDraft['tierMeasure']>;

/** How long typing settles before the preview asks again. */
const PREVIEW_WAIT = 400;

/** Tier rules and setting by hand, or a measure; choosing a measure starts with money spent. */
const ReachChoice = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();

  return (
    <SettingField
      control={control}
      name="tierMeasure"
      label={t('tiers-reached-by', 'How members reach tiers')}
      row
      controlInside
    >
      {(field) => (
        <Select
          value={field.value ? 'measure' : 'rules'}
          onValueChange={(next) =>
            field.onChange(next === 'measure' ? (field.value ?? 'spent') : null)
          }
        >
          <Form.Control>
            <Select.Trigger className="h-8">
              <Select.Value />
            </Select.Trigger>
          </Form.Control>
          <Select.Content>
            <Select.Item value="rules">
              {t('tiers-by-rules', 'By sales rules or by hand')}
            </Select.Item>
            <Select.Item value="measure">
              {t('tiers-by-purchases', 'By what they buy over time')}
            </Select.Item>
          </Select.Content>
        </Select>
      )}
    </SettingField>
  );
};

/** The first day that counts; none counts everything. */
const CountsFrom = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();
  const label = t('tier-counts-from', 'Count purchases from');

  return (
    <SettingField
      control={control}
      name="tierCountsFrom"
      label={label}
      description={t('tier-counts-from-hint', 'Purchases before it don’t count.')}
      row
    >
      {(field) => (
        <DateField
          variant="outline"
          className="w-full"
          label={label}
          placeholder={t('no-date', 'Any time')}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** How members reach tiers and, when by what they buy, the measure and its window. */
export const QualifyFields = () => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const { control } = useFormContext<WalletDraft>();
  const [measure, span] = useWatch({ control, name: ['tierMeasure', 'tierWindow'] });

  return (
    <SettingRows>
      <ReachChoice />
      {measure && (
        <ChoiceSetting
          control={control}
          name="tierMeasure"
          label={t('tier-measure', 'Measure')}
          description={t('tier-measure-hint', 'What a member’s tier follows.')}
          choices={labels.tierMeasure}
          row
        />
      )}
      {measure && (
        <ChoiceSetting
          control={control}
          name="tierWindow"
          label={t('tier-window', 'Window')}
          description={t('tier-window-hint', 'The time the measure counts over.')}
          choices={labels.tierWindow}
          row
        />
      )}
      {measure && span === 'rolling' && (
        <NumberSetting
          control={control}
          name="tierWindowMonths"
          label={t('months', 'Months')}
          unit={t('months-unit', 'months')}
          min={1}
          max={120}
          row
        />
      )}
      {measure && <CountsFrom />}
      {measure && (
        <SwitchSetting
          control={control}
          name="tierOnlyUp"
          label={t('tier-only-up', 'Never move members down')}
          description={t(
            'tier-only-up-hint',
            'A member keeps the highest tier reached, even when the total drops.',
          )}
        />
      )}
    </SettingRows>
  );
};

/** The window as dates: what counts now and, for a calendar year, last year's start. */
const useWindowLine = () => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return ({ current, previous }: TierPreview['window']) => {
    if (previous) {
      return t(
        'tier-window-years-line',
        'Counting this year from {{from}}, or last year from {{last}} when it gave more.',
        { from: dates.date(current.from), last: dates.date(previous.from) },
      );
    }

    return current.from
      ? t('tier-window-from-line', 'Counting from {{from}}.', { from: dates.date(current.from) })
      : t('tier-window-all-line', 'Counting all time.');
  };
};

/** Members per tier under the settings, the window's dates, and whether it counted a part. */
const PreviewTable = ({
  preview,
  tiers,
  stale,
}: {
  preview: TierPreview;
  /** The tiers previewed, in order; a new one has no key yet. */
  tiers: { key?: string; name: string }[];
  /** Still the last settings' answer while the new one loads. */
  stale: boolean;
}) => {
  const { t } = useTranslation('sales');
  const { number } = useFormat();
  const windowLine = useWindowLine();

  const rows = [
    ...tiers.map((tier, order) => ({
      id: tier.key ?? `new:${tier.name}`,
      name: tier.name,
      count: preview.tiers[order] ?? 0,
    })),
    { id: 'none', name: t('no-tier', 'No tier'), count: preview.untiered },
  ];

  return (
    <div
      aria-busy={stale}
      className={cn('flex flex-col gap-2 rounded-md bg-muted p-3 text-sm', stale && 'opacity-60')}
    >
      <p className="font-medium">{t('tier-preview-title', 'Members in each tier today')}</p>
      <dl className="flex flex-col gap-1">
        {rows.map((row) => (
          <div key={row.id} className="flex justify-between gap-6">
            <dt>{row.name}</dt>
            <dd className="tabular-nums">{number(row.count)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">{windowLine(preview.window)}</p>
      {preview.sampled && (
        <p className="text-xs text-muted-foreground">
          {t('tier-preview-sampled', 'Counted from the first {{total}} members.', {
            total: number(preview.total),
          })}
        </p>
      )}
    </div>
  );
};

/** The form's tier settings as the preview takes them, once typing settles. */
const usePreviewInput = (wallet: LoyaltyWallet | undefined, measure: Measure, currency: string) => {
  const { control } = useFormContext<WalletDraft>();

  const [ownerType, tierWindow, tierWindowMonths, tierCountsFrom, tierOnlyUp, tiers] = useWatch({
    control,
    name: ['ownerType', 'tierWindow', 'tierWindowMonths', 'tierCountsFrom', 'tierOnlyUp', 'tiers'],
  });

  const input = {
    walletId: wallet?.id,
    ownerType,
    tierMeasure: measure,
    tierWindow,
    tierWindowMonths: tierWindow === 'rolling' ? tierWindowMonths : null,
    tierCountsFrom,
    tierOnlyUp,
    tiers: tiersInputOf({ tiers, tierMeasure: measure }, currency),
  };

  const [settled] = useDebounce(input, PREVIEW_WAIT, {
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  return settled;
};

/** Requalifies every member under the saved settings, in the background. */
const Recalculate = ({ wallet }: { wallet: LoyaltyWallet }) => {
  const { t } = useTranslation('sales');
  const { isDirty } = useFormState<WalletDraft>();

  const handlers = useMutationHandlers([], () =>
    toast({
      title: t('tiers-recalculating', 'Recalculating: members move to their tiers in a moment.'),
    }),
  );

  const recalculate = useMutation(orpc.loyaltyWallets.recalculateTiers.mutationOptions(handlers));

  return (
    <div className="flex items-center gap-3">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={isDirty || recalculate.isPending}
        onClick={() => recalculate.mutate({ id: wallet.id })}
      >
        {recalculate.isPending ? <Spinner size="sm" /> : <IconRefresh />}
        {t('recalculate-now', 'Recalculate now')}
      </Button>
      <p className="text-xs text-muted-foreground">
        {isDirty
          ? t('recalculate-save-first', 'Saving the changes recalculates everyone.')
          : t('recalculate-hint', 'Moves every member to the tier the saved settings give.')}
      </p>
    </div>
  );
};

/** What the unsaved settings would do today, and recalculating a saved wallet now. */
export const TierPreviewPanel = ({
  wallet,
  measure,
  currency,
}: {
  wallet?: LoyaltyWallet;
  measure: Measure;
  currency: string;
}) => {
  const input = usePreviewInput(wallet, measure, currency);

  const preview = useQuery({
    ...orpc.loyaltyWallets.previewTiers.queryOptions({ input }),
    enabled: input.tiers.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  return (
    <div className="flex flex-col gap-3">
      {preview.error && <p className="text-sm text-destructive">{preview.error.message}</p>}
      {preview.data && !preview.error && (
        <PreviewTable
          preview={preview.data}
          tiers={input.tiers}
          stale={preview.isPlaceholderData}
        />
      )}
      {wallet?.tierMeasure && !wallet.archivedAt && <Recalculate wallet={wallet} />}
    </div>
  );
};
