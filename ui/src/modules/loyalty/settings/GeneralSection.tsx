import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { Form, Input, Select, amountStep } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  ChoiceSetting,
  FieldGrid,
  SettingField,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useLoyaltyLabels } from '@/loyalty/labels.ts';
import type { WalletDraft } from './walletDraft.ts';

const EVERYONE = 'everyone';

/** An amount in the organisation's currency, typed as the member reads it. */
const AmountSetting = ({
  name,
  label,
  description,
  currency,
}: {
  name: 'currencyRatio' | 'pointValue';
  label: string;
  description: string;
  currency: string;
}) => {
  const { control } = useFormContext<WalletDraft>();

  return (
    <SettingField
      control={control}
      name={name}
      label={`${label} (${currency})`}
      description={description}
    >
      {(field) => (
        <Input
          type="number"
          min={0}
          step={amountStep(currency)}
          name={field.name}
          ref={field.ref}
          onBlur={field.onBlur}
          value={field.value}
          onChange={(event) => field.onChange(event.target.value)}
        />
      )}
    </SettingField>
  );
};

/** Who may earn: everyone, or the customers or companies in one of core's shared lists. */
const SegmentSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();
  const ownerType = useWatch({ control, name: 'ownerType' });

  const views = useQuery({
    ...core.views.list.queryOptions({
      input: { recordType: ownerType === 'company' ? 'company' : 'customer' },
    }),
    enabled: ownerType !== 'user',
  });

  if (ownerType === 'user') return null;

  return (
    <SettingField
      control={control}
      name="earnSegmentId"
      label={t('who-earns', 'Who earns')}
      description={t(
        'who-earns-hint',
        'A shared list in Contacts. Only its members earn points here.',
      )}
      controlInside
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
            {(views.data?.data ?? [])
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

/** The wallet's name and owners, its point rates, and what freezing an account stops. */
export const GeneralSection = ({ isNew, currency }: { isNew: boolean; currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();
  const labels = useLoyaltyLabels();
  const ownerType = useWatch({ control, name: 'ownerType' });

  return (
    <SettingsSection
      title={t('general', 'General')}
      description={t(
        'wallet-general-hint',
        'What the points are called, whose they are and what one is worth.',
      )}
    >
      <FieldGrid>
        <TextSetting control={control} name="name" label={t('name', 'Name')} />
        {isNew ? (
          <ChoiceSetting
            control={control}
            name="ownerType"
            label={t('owners', 'Owners')}
            choices={labels.ownerType}
          />
        ) : (
          <Form.Item>
            <Form.Label>{t('owners', 'Owners')}</Form.Label>
            <p className="flex h-8 items-center text-sm">{labels.ownerType[ownerType]}</p>
          </Form.Item>
        )}
        <AmountSetting
          name="currencyRatio"
          currency={currency}
          label={t('spend-per-point', 'Spent for one point')}
          description={t('spend-per-point-hint', 'How much a purchase spends to earn one point.')}
        />
        <AmountSetting
          name="pointValue"
          currency={currency}
          label={t('point-value', 'One point pays')}
          description={t('point-value-hint', 'How much one point takes off a purchase.')}
        />
        <ChoiceSetting
          control={control}
          name="frozenBlocks"
          label={t('freezing-stops', 'Freezing an account stops')}
          choices={labels.frozenBlocks}
        />
        <SegmentSetting />
      </FieldGrid>
    </SettingsSection>
  );
};
