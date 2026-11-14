import { Input, Switch } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import type { Overrides } from '../../lib/types.ts';

type TextKey =
  | 'companyName'
  | 'merchantTin'
  | 'districtCode'
  | 'posNo'
  | 'branchNo'
  | 'classificationCode';

type PercentKey = 'vatPercent' | 'cityTaxPercent';

type FlagKey = 'hasVat' | 'hasCityTax' | 'skip' | 'sendEmail';

/** The settings a stage may change; the organisation's form has them all. */
export type ReceiptFieldValues = Pick<Overrides, TextKey | PercentKey | FlagKey>;

type Props = {
  /** Keeps ids apart when two forms are on the page. */
  idPrefix: string;
  value: ReceiptFieldValues;
  /** A stage's form: the organisation's values show through what is left empty. */
  inherited?: ReceiptFieldValues;
  onChange: (patch: ReceiptFieldValues) => void;
};

const TEXT: { key: TextKey; pattern?: string; required?: boolean }[] = [
  { key: 'companyName', required: true },
  { key: 'merchantTin', pattern: '\\d{11,14}', required: true },
  { key: 'districtCode', pattern: '\\d{4}', required: true },
  { key: 'classificationCode', pattern: '\\d{7}', required: true },
  { key: 'posNo' },
  { key: 'branchNo' },
];

const useFieldLabels = () => {
  const { t } = useTranslation('sales');

  return {
    companyName: t('company-name', 'Company name'),
    merchantTin: t('merchant-tin', 'Merchant tax number'),
    districtCode: t('district-code', 'District code (4 digits)'),
    classificationCode: t('classification-code', 'Default classification code (7 digits)'),
    posNo: t('pos-no', 'POS number'),
    branchNo: t('branch-no', 'Branch number'),
    hasVat: t('has-vat', 'Charge VAT'),
    vatPercent: t('vat-percent', 'VAT percent'),
    hasCityTax: t('has-city-tax', 'Charge city tax'),
    cityTaxPercent: t('city-tax-percent', 'City tax percent'),
    skip: t('skip-ebarimt', 'Keep receipts without sending them to eBarimt'),
    sendEmail: t('send-email', 'Email the receipt to the buyer'),
  } satisfies Record<TextKey | PercentKey | FlagKey, string>;
};

const Flag = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <span className="flex items-center gap-2 text-sm">
    <Switch checked={checked} aria-label={label} onCheckedChange={onChange} />
    {label}
  </span>
);

const patchOf = <K extends keyof ReceiptFieldValues>(key: K, next: ReceiptFieldValues[K]) => {
  const patch: ReceiptFieldValues = {};

  patch[key] = next;

  return patch;
};

/** The merchant and tax fields shared by the organisation's settings and a stage's. */
export const ReceiptFields = ({ idPrefix, value, inherited, onChange }: Props) => {
  const labels = useFieldLabels();

  const text = (key: TextKey, raw: string) =>
    onChange(patchOf(key, inherited ? raw.trim() || undefined : raw));

  const percent = (key: PercentKey, raw: string) =>
    onChange(patchOf(key, raw === '' && inherited ? undefined : Number(raw)));

  const flag = (key: FlagKey) => value[key] ?? inherited?.[key] ?? false;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {TEXT.map(({ key, pattern, required }) => (
        <Field key={key} id={`${idPrefix}-${key}`} label={labels[key]}>
          <Input
            id={`${idPrefix}-${key}`}
            required={required && !inherited}
            pattern={pattern}
            maxLength={200}
            placeholder={inherited?.[key]}
            value={value[key] ?? ''}
            onChange={(event) => text(key, event.target.value)}
          />
        </Field>
      ))}
      {(['hasVat', 'hasCityTax'] as const).map((key) => {
        const percentKey = key === 'hasVat' ? 'vatPercent' : 'cityTaxPercent';

        return (
          <span key={key} className="flex flex-col gap-2">
            <Flag
              label={labels[key]}
              checked={flag(key)}
              onChange={(on) => onChange(patchOf(key, on))}
            />
            {flag(key) && (
              <Field id={`${idPrefix}-${percentKey}`} label={labels[percentKey]}>
                <Input
                  id={`${idPrefix}-${percentKey}`}
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  placeholder={inherited?.[percentKey]?.toString()}
                  value={value[percentKey] ?? ''}
                  onChange={(event) => percent(percentKey, event.target.value)}
                />
              </Field>
            )}
          </span>
        );
      })}
      {(['skip', 'sendEmail'] as const).map((key) => (
        <Flag
          key={key}
          label={labels[key]}
          checked={flag(key)}
          onChange={(on) => onChange(patchOf(key, on))}
        />
      ))}
    </div>
  );
};
