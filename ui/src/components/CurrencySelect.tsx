import { useTranslation } from 'react-i18next';
import { Picker, type PickerOption } from './Picker.tsx';

const byLanguage = new Map<string, PickerOption[]>();

/** Every currency the browser knows, by code with its name: "USD · US Dollar". */
const currencyOptions = (language: string) => {
  const known = byLanguage.get(language);

  if (known) return known;

  const names = new Intl.DisplayNames([language], { type: 'currency' });

  const options = Intl.supportedValuesOf('currency').map((code) => ({
    value: code,
    label: `${code} · ${names.of(code) ?? code}`,
  }));

  byLanguage.set(language, options);

  return options;
};

/** One ISO 4217 currency, searchable by code or name; the closed control shows the code. */
export const CurrencySelect = ({
  value,
  onChange,
  label,
  disabled,
  variant = 'ghost',
  className,
}: {
  value: string;
  onChange: (currency: string) => void;
  /** Names the control for screen readers. */
  label: string;
  disabled?: boolean;
  variant?: 'ghost' | 'outline';
  className?: string;
}) => {
  const { i18n } = useTranslation('sales');

  return (
    <Picker
      variant={variant}
      className={className}
      label={label}
      disabled={disabled}
      options={currencyOptions(i18n.language)}
      value={value}
      display={<span className="truncate">{value}</span>}
      onChange={(next) => {
        if (next && next !== value) onChange(next);
      }}
    />
  );
};
