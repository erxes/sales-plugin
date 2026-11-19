import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, fromAmountInput, Input, Label, useFormat } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import {
  ChoiceSetting,
  FieldGrid,
  NumberSetting,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { orpc } from '~/orpc.ts';
import { SCORE_STATUSES, useScoreLabels, useWalletOptions } from '../labels.ts';
import { blankRow, type CampaignDraft, earnTableOf } from './campaignDraft.ts';
import { EarnRowEditor } from './EarnRowEditor.tsx';

/** The wallet's live tiers, for the table's columns. */
export const useWalletTiers = (walletId: string | null) => {
  const wallet = useQuery({
    ...orpc.loyaltyWallets.get.queryOptions({ input: { id: walletId ?? '' } }),
    enabled: Boolean(walletId),
  });

  return (wallet.data?.tiers ?? []).filter((tier) => !tier.deprecated);
};

export const GeneralSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useScoreLabels();
  const wallets = useWalletOptions();

  return (
    <SettingsSection
      title={t('campaign', 'Campaign')}
      description={t(
        'score-campaign-hint',
        'What the campaign is called and whose points it moves.',
      )}
    >
      <FieldGrid>
        <TextSetting control={control} name="title" label={t('title', 'Title')} />
        <ChoiceSetting
          control={control}
          name="status"
          label={t('status', 'Status')}
          choices={Object.fromEntries(SCORE_STATUSES.map((value) => [value, labels.status[value]]))}
        />
        <SettingField
          control={control}
          name="walletId"
          label={t('wallet', 'Wallet')}
          description={t(
            'wallet-locked-hint',
            'Once the campaign has moved points, it stays in its wallet.',
          )}
        >
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('wallet', 'Wallet')}
              options={wallets}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <NumberSetting
          control={control}
          name="order"
          label={t('order', 'Order')}
          description={t('order-hint', 'Lower comes first in lists.')}
          min={0}
          step={1}
        />
      </FieldGrid>
      <TextSetting
        control={control}
        name="description"
        label={t('description', 'Description')}
        multiline
      />
    </SettingsSection>
  );
};

/** What the table being edited gives a plain purchase, per tier, as the API counts it. */
const Preview = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { control, getValues } = useFormContext<CampaignDraft>();
  const { number } = useFormat();
  const [amount, setAmount] = useState(100_000);

  // Any change redraws the preview from the form as it stands.
  useWatch({ control });

  const draft = useDeferredValue(getValues());
  const walletId = draft.walletId;

  const preview = useQuery({
    ...orpc.scoreCampaigns.tablePreview.queryOptions({
      input: {
        walletId: walletId ?? '',
        amount: fromAmountInput(String(amount), currency),
        table: earnTableOf(draft, currency),
      },
    }),
    enabled: Boolean(walletId),
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-2 rounded-md bg-muted/50 p-4">
      <div className="flex items-center gap-2">
        <Label htmlFor="score-preview-amount">{t('a-purchase-of', 'A purchase of')}</Label>
        <Input
          id="score-preview-amount"
          type="number"
          className="w-40"
          min={0}
          value={amount}
          onChange={(event) => setAmount(Number(event.target.value))}
        />
        <span className="text-sm text-muted-foreground">{currency}</span>
      </div>
      {!walletId && (
        <p className="text-sm text-muted-foreground">
          {t('pick-wallet-to-preview', 'Pick a wallet to see what it earns.')}
        </p>
      )}
      {(preview.data ?? []).map((tier) => (
        <div key={tier.tierKey ?? 'none'} className="flex justify-between text-sm">
          <span>{tier.tierName ?? t('no-tier', 'No tier')}</span>
          <span className="font-medium">
            {number(tier.total)} {t('points-unit', 'points')}
          </span>
        </div>
      ))}
    </div>
  );
};

export const EarnTableSection = ({
  currency,
  canChange,
}: {
  currency: string;
  canChange: boolean;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useScoreLabels();
  const rows = useFieldArray({ control, name: 'rows' });
  const tiers = useWalletTiers(useWatch({ control, name: 'walletId' }));

  return (
    <SettingsSection
      title={t('earning-table', 'Earning table')}
      description={t(
        'earning-table-hint',
        'The first base row that applies earns; every bonus row that applies adds to it.',
      )}
    >
      <FieldGrid>
        <ChoiceSetting
          control={control}
          name="amountSource"
          label={t('counts', 'Counts')}
          choices={labels.amountSource}
        />
        <ChoiceSetting
          control={control}
          name="rounding"
          label={t('rounding', 'Rounding')}
          choices={labels.rounding}
        />
      </FieldGrid>
      {rows.fields.map((row, index) => (
        <EarnRowEditor
          key={row.id}
          index={index}
          tiers={tiers}
          currency={currency}
          canChange={canChange}
          onRemove={() => rows.remove(index)}
        />
      ))}
      {canChange && (
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => rows.append(blankRow('base'))}>
            <IconPlus />
            {t('add-base-row', 'Add base row')}
          </Button>
          <Button variant="outline" onClick={() => rows.append(blankRow('bonus'))}>
            <IconPlus />
            {t('add-bonus-row', 'Add bonus row')}
          </Button>
        </div>
      )}
      <Preview currency={currency} />
    </SettingsSection>
  );
};

export const SpendSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();

  return (
    <SettingsSection
      title={t('spending', 'Spending')}
      description={t('spending-hint', 'How deals and POS orders may pay with these points.')}
    >
      <FieldGrid columns={3}>
        <NumberSetting
          control={control}
          name="minBalance"
          label={t('min-balance', 'Least balance to pay')}
          min={0}
          step="any"
        />
        <NumberSetting
          control={control}
          name="maxShare"
          label={t('max-share', 'Most of an order (%)')}
          min={0}
          max={100}
          step="any"
        />
        <NumberSetting
          control={control}
          name="step"
          label={t('spend-step', 'In steps of (points)')}
          min={0}
          step="any"
        />
      </FieldGrid>
    </SettingsSection>
  );
};

export const RestrictionsSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();

  return (
    <SettingsSection
      title={t('restrictions', 'Restrictions')}
      description={t(
        'score-restrictions-hint',
        'The products that earn points. Empty: every product.',
      )}
    >
      <SettingField control={control} name="scope">
        {(field) => (
          <ScopeFields
            value={field.value}
            onChange={(patch) => field.onChange({ ...field.value, ...patch })}
          />
        )}
      </SettingField>
      <SwitchSetting
        control={control}
        name="discountCheck"
        label={t('skip-discounted', 'Discounted items earn nothing')}
      />
    </SettingsSection>
  );
};
