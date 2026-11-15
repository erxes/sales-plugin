import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  FieldGrid,
  NumberSetting,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import type { Overrides } from '~/lib/types.ts';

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

const TEXT: TextKey[] = [
  'companyName',
  'merchantTin',
  'districtCode',
  'classificationCode',
  'posNo',
  'branchNo',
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

/**
 * The merchant's fields: its name and numbers. On a stage's form `inherited`
 * holds the organisation's values, shown through what is left empty.
 */
export const MerchantFields = ({ inherited }: { inherited?: ReceiptFieldValues }) => {
  const labels = useFieldLabels();
  const { control } = useFormContext<ReceiptFieldValues>();

  return (
    <FieldGrid>
      {TEXT.map((key) => (
        <TextSetting
          key={key}
          control={control}
          name={key}
          label={labels[key]}
          blank={inherited ? 'undefined' : 'keep'}
          placeholder={inherited?.[key]}
        />
      ))}
    </FieldGrid>
  );
};

/** VAT and city tax, each with its percent while on; then sending and emailing. */
export const TaxFields = ({ inherited }: { inherited?: ReceiptFieldValues }) => {
  const labels = useFieldLabels();
  const { control } = useFormContext<ReceiptFieldValues>();
  const [hasVat, hasCityTax] = useWatch({ control, name: ['hasVat', 'hasCityTax'] });

  const on = {
    hasVat: hasVat ?? inherited?.hasVat ?? false,
    hasCityTax: hasCityTax ?? inherited?.hasCityTax ?? false,
  };

  // A stage's switch shows the organisation's value until the stage sets its own.
  const toggle = (key: FlagKey) => ({
    isOn: (value: boolean | undefined) => value ?? inherited?.[key] ?? false,
    valueOf: (next: boolean) => next,
  });

  return (
    <div className="flex flex-col gap-4">
      {(['hasVat', 'hasCityTax'] as const).map((key) => {
        const percentKey = key === 'hasVat' ? 'vatPercent' : 'cityTaxPercent';

        return (
          <div key={key} className="flex flex-col gap-4">
            <SwitchSetting control={control} name={key} label={labels[key]} toggle={toggle(key)} />
            {on[key] && (
              <FieldGrid>
                <NumberSetting
                  control={control}
                  name={percentKey}
                  label={labels[percentKey]}
                  blank="undefined"
                  min={0}
                  max={100}
                  step="any"
                  placeholder={inherited?.[percentKey]?.toString()}
                />
              </FieldGrid>
            )}
          </div>
        );
      })}
      {(['skip', 'sendEmail'] as const).map((key) => (
        <SwitchSetting
          key={key}
          control={control}
          name={key}
          label={labels[key]}
          toggle={toggle(key)}
        />
      ))}
    </div>
  );
};
