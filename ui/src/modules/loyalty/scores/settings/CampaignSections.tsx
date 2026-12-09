import { orpc as core } from '@erxes/core-contract/client';
import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Form, fromAmountInput, Input, Label, Select, useFormat } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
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
import { SCORE_STATUSES, useScoreLabels } from '@/loyalty/scores/labels.ts';
import { ProgramSetting, useProgram } from '@/loyalty/programs.tsx';
import { toMain, toSmallest } from '@/loyalty/restrictionsDraft.ts';
import { blankRow, type CampaignDraft, earnTableOf } from './campaignDraft.ts';
import { EarnRowEditor } from './EarnRowEditor.tsx';

const EVERYONE = 'everyone';

/** Who may earn: everyone, or the customers or companies in one of core's shared lists. */
const SegmentSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const customers = useQuery(core.views.list.queryOptions({ input: { recordType: 'customer' } }));
  const companies = useQuery(core.views.list.queryOptions({ input: { recordType: 'company' } }));
  const views = [...(customers.data?.data ?? []), ...(companies.data?.data ?? [])];

  return (
    <SettingField
      control={control}
      name="earnSegmentId"
      label={t('who-earns', 'Who earns')}
      description={t(
        'who-earns-campaign-hint',
        'A shared list in Contacts. Only its members earn under this campaign.',
      )}
    >
      {(field) => (
        <Select
          value={field.value ?? EVERYONE}
          onValueChange={(value) => field.onChange(value === EVERYONE ? null : value)}
        >
          <Form.Control>
            <Select.Trigger className="h-8">
              <Select.Value />
            </Select.Trigger>
          </Form.Control>
          <Select.Content>
            <Select.Item value={EVERYONE}>{t('everyone', 'Everyone')}</Select.Item>
            {views
              .filter((view) => view.shared || view.id === field.value)
              .map((view) => (
                <Select.Item key={view.id} value={view.id}>
                  {view.name}
                </Select.Item>
              ))}
          </Select.Content>
        </Select>
      )}
    </SettingField>
  );
};

export const GeneralSection = () => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<CampaignDraft>();
  const labels = useScoreLabels();

  return (
    <SettingsSection
      title={t('campaign', 'Campaign')}
      description={t(
        'score-campaign-hint',
        'What the campaign is called and the programme it earns in.',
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
        <ProgramSetting
          control={control}
          name="programId"
          label={t('program', 'Programme')}
          description={t(
            'program-locked-hint',
            'Once the campaign has moved points, it stays in its programme.',
          )}
          onPicked={() => setValue('earnSegmentId', null)}
        />
        <SegmentSetting />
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
  const { control } = useFormContext<CampaignDraft>();
  const { number } = useFormat();
  const [amount, setAmount] = useState(100_000);

  // Any change redraws the preview from the form as it stands. The values are watched, not read
  // with getValues: the React Compiler keeps a getValues call's first answer.
  const draft = useDeferredValue(useWatch({ control, compute: (values) => ({ ...values }) }));
  const programId = draft.programId;

  const preview = useQuery({
    ...orpc.scoreCampaigns.tablePreview.queryOptions({
      input: {
        programId: programId ?? '',
        moneyPerPoint: toSmallest(draft.moneyPerPoint, currency),
        amount: fromAmountInput(String(amount), currency),
        table: earnTableOf(draft, currency),
      },
    }),
    enabled: Boolean(programId),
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
      {!programId && (
        <p className="text-sm text-muted-foreground">
          {t('pick-program-to-preview', 'Pick a programme to see what it earns.')}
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
  const program = useProgram(useWatch({ control, name: 'programId' }));
  const tiers = program?.tiers ?? [];

  return (
    <SettingsSection
      title={t('earning-table', 'Earning table')}
      description={t(
        'earning-table-hint',
        'The first base row that applies earns; every bonus row that applies adds to it.',
      )}
    >
      <FieldGrid columns={3}>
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
        <NumberSetting
          control={control}
          name="moneyPerPoint"
          label={t('money-per-point', 'Money per point')}
          description={t(
            'money-per-point-hint',
            'Every this much counted earns a point. Empty: what a point pays.',
          )}
          placeholder={program ? String(toMain(program.pointValue, currency)) : undefined}
          unit={currency}
          min={0}
          step="any"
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
