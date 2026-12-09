import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, fromAmountInput, Input, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Picker, type PickerOption } from '~/components/Picker.tsx';
import { PlainField } from '~/components/SettingsFields.tsx';
import { useProgramTiers } from '@/loyalty/programs.tsx';

export type Band = { tier: string; min?: number | null; max?: number | null };

/** An amount typed in the main unit, kept in the smallest. */
const AmountBox = ({
  label,
  currency,
  value,
  onChange,
}: {
  label: string;
  currency: string;
  value: number | null | undefined;
  onChange: (value: number | null) => void;
}) => (
  <PlainField label={`${label} (${currency})`}>
    <Input
      type="number"
      min={0}
      step="any"
      value={value === null || value === undefined ? '' : toAmountInput(value, currency)}
      onChange={(event) =>
        onChange(event.target.value === '' ? null : fromAmountInput(event.target.value, currency))
      }
    />
  </PlainField>
);

const BandRow = ({
  band,
  options,
  currency,
  onChange,
  onRemove,
}: {
  band: Band;
  options: PickerOption[];
  currency: string;
  onChange: (patch: Partial<Band>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex items-end gap-2">
      <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
        <PlainField label={t('tier', 'Tier')}>
          <Picker
            variant="outline"
            className="w-full"
            label={t('tier', 'Tier')}
            options={options}
            value={band.tier}
            onChange={(tier) => onChange({ tier: tier ?? '' })}
          />
        </PlainField>
        <AmountBox
          label={t('from-amount', 'From')}
          currency={currency}
          value={band.min}
          onChange={(min) => onChange({ min })}
        />
        <AmountBox
          label={t('below-amount', 'Below')}
          currency={currency}
          value={band.max}
          onChange={(max) => onChange({ max })}
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-band', 'Remove band')}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </div>
  );
};

/**
 * The amount bands that pick a tier, one band a tier: the band holding the purchase's amount
 * sets it. Amounts are kept in the smallest unit and typed in the main one.
 */
export const BandsEditor = ({
  programId,
  currency,
  value,
  onChange,
}: {
  programId: string | null;
  currency: string;
  value: Band[];
  onChange: (bands: Band[]) => void;
}) => {
  const { t } = useTranslation('sales');
  const options = useProgramTiers(programId).map((tier) => ({ value: tier.key, label: tier.name }));
  const taken = (tier: string) => value.some((band) => band.tier === tier);
  const free = options.find((option) => !taken(option.value));

  return (
    <div className="space-y-2">
      {value.map((band, index) => (
        <BandRow
          key={band.tier}
          band={band}
          currency={currency}
          options={options.filter((option) => option.value === band.tier || !taken(option.value))}
          onChange={(patch) =>
            onChange(value.map((item, at) => (at === index ? { ...item, ...patch } : item)))
          }
          onRemove={() => onChange(value.filter((_, at) => at !== index))}
        />
      ))}
      <Button
        type="button"
        variant="ghost"
        disabled={!free}
        onClick={() => free && onChange([...value, { tier: free.value, min: null, max: null }])}
      >
        <IconPlus />
        {t('add-band', 'Add band')}
      </Button>
    </div>
  );
};
