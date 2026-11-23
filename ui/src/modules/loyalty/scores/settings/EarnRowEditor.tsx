import { IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MultiPicker, Picker } from '~/components/Picker.tsx';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SOURCES, useScoreLabels, VALUE_TYPES } from '@/loyalty/scores/labels.ts';
import { type CampaignDraft, NO_TIER } from './campaignDraft.ts';

/** What a row's value counts in. */
const useUnit = () => {
  const { t } = useTranslation('sales');

  return {
    percent: '%',
    multiplier: '×',
    fixed: t('points', 'Points'),
  };
};

/** The row's value: one for every tier, or one per tier; a blank tier earns nothing. */
const ValueFields = ({
  index,
  tiers,
}: {
  index: number;
  tiers: { key: string; name: string }[];
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const unit = useUnit();

  const [sameForAll, valueType] = useWatch({
    control,
    name: [`rows.${index}.sameForAll`, `rows.${index}.valueType`],
  });

  const label = (name: string) => `${name} (${unit[valueType]})`;

  return (
    <>
      {tiers.length > 0 && (
        <SwitchSetting
          control={control}
          name={`rows.${index}.sameForAll`}
          label={t('same-for-every-tier', 'The same for every tier')}
        />
      )}
      {sameForAll || !tiers.length ? (
        <FieldGrid columns={3}>
          <NumberSetting
            control={control}
            name={`rows.${index}.all`}
            label={label(t('value', 'Value'))}
            min={0}
            step="any"
          />
        </FieldGrid>
      ) : (
        <FieldGrid columns={3}>
          {[{ key: NO_TIER, name: t('no-tier', 'No tier') }, ...tiers].map((tier) => (
            <NumberSetting
              key={tier.key}
              control={control}
              name={`rows.${index}.byTier.${tier.key}`}
              label={label(tier.name)}
              min={0}
              step="any"
            />
          ))}
        </FieldGrid>
      )}
    </>
  );
};

/** The row's name, kind and what its value counts. */
const RowHead = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<CampaignDraft>();
  const labels = useScoreLabels();
  const kind = useWatch({ control, name: `rows.${index}.kind` });

  return (
    <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
      <TextSetting control={control} name={`rows.${index}.name`} label={t('name', 'Name')} />
      <SettingField control={control} name={`rows.${index}.kind`} label={t('kind', 'Kind')}>
        {(field) => (
          <Picker
            variant="outline"
            className="w-full"
            label={t('kind', 'Kind')}
            options={(['base', 'bonus'] as const).map((value) => ({
              value,
              label: labels.kind[value],
            }))}
            value={field.value}
            onChange={(value) => {
              if (value !== 'base' && value !== 'bonus') return;

              field.onChange(value);
              setValue(`rows.${index}.valueType`, VALUE_TYPES[value][0]);
            }}
          />
        )}
      </SettingField>
      <SettingField control={control} name={`rows.${index}.valueType`} label={t('gives', 'Gives')}>
        {(field) => (
          <Picker
            variant="outline"
            className="w-full"
            label={t('gives', 'Gives')}
            options={VALUE_TYPES[kind].map((value) => ({
              value,
              label: labels.valueType[value],
            }))}
            value={field.value}
            onChange={(value) => value && field.onChange(value)}
          />
        )}
      </SettingField>
    </div>
  );
};

/** When the row applies: the amount, its cap, where it was earned and which products. */
const RowConditions = ({ index, currency }: { index: number; currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const labels = useScoreLabels();
  const kind = useWatch({ control, name: `rows.${index}.kind` });

  return (
    <>
      <FieldGrid columns={3}>
        <NumberSetting
          control={control}
          name={`rows.${index}.minAmount`}
          label={`${t('minimum-amount', 'From an amount of')} (${currency})`}
          min={0}
          step="any"
        />
        <NumberSetting
          control={control}
          name={`rows.${index}.maxAmount`}
          label={`${t('maximum-amount', 'Up to an amount of')} (${currency})`}
          min={0}
          step="any"
        />
        {kind === 'bonus' && (
          <NumberSetting
            control={control}
            name={`rows.${index}.cap`}
            label={t('cap-points', 'At most (points)')}
            min={0}
            step="any"
          />
        )}
      </FieldGrid>
      <FieldGrid>
        <SettingField
          control={control}
          name={`rows.${index}.sources`}
          label={t('earned-on', 'Earned on')}
          description={t('earned-on-hint', 'Empty: deals and POS orders.')}
        >
          {(field) => (
            <MultiPicker
              variant="outline"
              className="w-full"
              label={t('earned-on', 'Earned on')}
              placeholder={t('deals-and-pos', 'Deals and POS orders')}
              options={SOURCES.map((value) => ({ value, label: labels.source[value] }))}
              values={field.value}
              onChange={(values) =>
                field.onChange(SOURCES.filter((source) => values.includes(source)))
              }
            />
          )}
        </SettingField>
        <SwitchSetting
          control={control}
          name={`rows.${index}.firstPurchase`}
          label={t('first-purchase-only', 'First purchase only')}
          description={t(
            'first-purchase-only-hint',
            'Only when the owner has earned nothing from this campaign yet.',
          )}
        />
      </FieldGrid>
      <SettingField control={control} name={`rows.${index}.scope`}>
        {(field) => (
          <ScopeFields
            value={field.value}
            onChange={(patch) => field.onChange({ ...field.value, ...patch })}
          />
        )}
      </SettingField>
    </>
  );
};

/** One row of the earning table: what it gives, to whom, and when it applies. */
export const EarnRowEditor = ({
  index,
  tiers,
  currency,
  canChange,
  onRemove,
}: {
  index: number;
  tiers: { key: string; name: string }[];
  currency: string;
  canChange: boolean;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="space-y-4 rounded-md border p-4">
      <div className="flex items-start gap-2">
        <RowHead index={index} />
        {canChange && (
          <Button
            variant="ghost"
            size="icon"
            className="mt-6"
            aria-label={t('remove-row', 'Remove row')}
            onClick={onRemove}
          >
            <IconTrash />
          </Button>
        )}
      </div>
      <ValueFields index={index} tiers={tiers} />
      <RowConditions index={index} currency={currency} />
    </div>
  );
};
