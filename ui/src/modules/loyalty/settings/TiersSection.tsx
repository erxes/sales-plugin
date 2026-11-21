import { IconTrash } from '@tabler/icons-react';
import { amountStep, Button, Form, Input, InputGroup } from 'erxes-ui';
import { useFieldArray, useFormContext, useFormState, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingField } from '~/components/SettingsFields.tsx';
import { AddRow, SortableList, SortableRow } from '~/components/SortableList.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { QualifyFields, TierPreviewPanel } from './TierQualify.tsx';
import type { WalletDraft } from './walletDraft.ts';

type Measure = NonNullable<WalletDraft['tierMeasure']>;

/** What a tier needs, in the measure's unit: money spent, points earned or purchases. */
const ThresholdInput = ({
  index,
  measure,
  currency,
}: {
  index: number;
  measure: Measure;
  currency: string;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<WalletDraft>();

  const units = {
    spent: { label: currency, step: amountStep(currency) },
    earned: { label: t('points', 'Points'), step: 'any' },
    purchases: { label: t('purchases', 'Purchases'), step: 1 },
  } as const;

  return (
    <SettingField
      control={control}
      name={`tiers.${index}.threshold`}
      label={t('threshold', 'Threshold')}
      hideLabel
      className="w-44 shrink-0"
      controlInside
    >
      {(field) => (
        <InputGroup>
          <Form.Control>
            <InputGroup.Input
              type="number"
              inputMode="decimal"
              min={0}
              step={units[measure].step}
              // The lowest tier's blank is 0: everyone reaches it.
              placeholder={index === 0 ? '0' : undefined}
              {...field}
            />
          </Form.Control>
          <InputGroup.Addon align="end">
            <span className="text-xs text-muted-foreground">{units[measure].label}</span>
          </InputGroup.Addon>
        </InputGroup>
      )}
    </SettingField>
  );
};

/** One tier: its place, its name and, when tiers follow a measure, what it needs. */
const TierRow = ({
  id,
  index,
  measure,
  currency,
  onRemove,
}: {
  id: string;
  index: number;
  measure: WalletDraft['tierMeasure'];
  currency: string;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { control, register } = useFormContext<WalletDraft>();
  const name = useWatch({ control, name: `tiers.${index}.name` }) || String(index + 1);

  return (
    <SortableRow id={id} label={t('move-named', 'Move {{name}}', { name })}>
      <span className="flex h-8 w-5 shrink-0 items-center justify-end text-xs text-muted-foreground tabular-nums">
        {index + 1}
      </span>
      <Input
        className="h-8 flex-1"
        aria-label={t('tier-name', 'Tier name')}
        maxLength={100}
        {...register(`tiers.${index}.name`)}
      />
      {measure && <ThresholdInput index={index} measure={measure} currency={currency} />}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-named', 'Remove {{name}}', { name })}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </SortableRow>
  );
};

/**
 * The tiers, lowest first, and how members reach them: by sales rules and by hand, or by what
 * they buy over time, each tier from its threshold up. A renamed tier keeps its accounts; a
 * removed one is retired, kept on the accounts that hold it, and comes back when listed again
 * by name.
 */
export const TiersSection = ({
  wallet,
  currency,
}: {
  wallet?: LoyaltyWallet;
  currency: string;
}) => {
  const { t } = useTranslation('sales');
  const { control, getValues } = useFormContext<WalletDraft>();
  const tiers = useFieldArray({ control, name: 'tiers', keyName: 'rowId' });
  const measure = useWatch({ control, name: 'tierMeasure' });
  const { errors } = useFormState({ control, name: 'tiers' });
  const listError = errors.tiers?.root?.message ?? errors.tiers?.message;
  const retired = (wallet?.tiers ?? []).filter((tier) => tier.deprecated);
  const ids = tiers.fields.map((tier) => tier.rowId);

  return (
    <SettingsSection
      title={t('tiers', 'Tiers')}
      description={t('tiers-hint', 'Levels an account moves through, lowest first.')}
    >
      <QualifyFields />
      {tiers.fields.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('no-tiers', 'No tiers: accounts only hold points.')}
        </p>
      )}
      <SortableList
        ids={ids}
        nameOf={(id) => getValues(`tiers.${ids.indexOf(String(id))}.name`) || String(id)}
        onMove={(from, to) => tiers.move(from, to)}
        footer={
          <AddRow
            placeholder={t('new-tier', 'New tier')}
            action={t('add-tier', 'Add tier')}
            onAdd={(name) => tiers.append({ name, threshold: '' })}
          />
        }
      >
        {tiers.fields.map((tier, index) => (
          <TierRow
            key={tier.rowId}
            id={tier.rowId}
            index={index}
            measure={measure}
            currency={currency}
            onRemove={() => tiers.remove(index)}
          />
        ))}
      </SortableList>
      {listError && <p className="text-sm text-destructive">{listError}</p>}
      {retired.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('retired-tiers', 'Retired: {{names}}. Add one by the same name to bring it back.', {
            names: retired.map((tier) => tier.name).join(', '),
          })}
        </p>
      )}
      {measure && <TierPreviewPanel wallet={wallet} measure={measure} currency={currency} />}
    </SettingsSection>
  );
};
