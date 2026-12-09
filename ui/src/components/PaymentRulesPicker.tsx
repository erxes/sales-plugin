import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Client } from '@sales/api';
import { MultiPicker } from './Picker.tsx';

/** One of a pipeline's or POS's payment types, as their forms hold them. */
export type PaymentRow = NonNullable<
  Parameters<Client['pipelines']['update']>[0]['paymentTypes']
>[number];

/** The rules a payment type may follow, each a flag on it. */
const RULES = ['online', 'mustCustomer', 'notSplit', 'requireCode', 'skipEbarimt'] as const;

type PaymentRule = (typeof RULES)[number];

/** A money row's rules; paying by an online invoice only where core's invoices pay (deals). */
export const moneyRules = (online: boolean) => RULES.filter((rule) => online || rule !== 'online');

/** Points always need the sale's owner and pay beside money, so a programme's row takes these. */
export const POINTS_RULES: PaymentRule[] = ['requireCode', 'skipEbarimt'];

/**
 * A payment type's rules, picked from a list: paid by an online invoice (a pipeline's only), only
 * with a customer, never beside another payment, after the customer's code, or without a receipt.
 * `index` is the row's place in the form's `paymentTypes`.
 */
export const PaymentRulesPicker = ({
  index,
  row,
  offered,
}: {
  index: number;
  row: PaymentRow | undefined;
  offered: PaymentRule[];
}) => {
  const { t } = useTranslation('sales');
  const { setValue } = useFormContext<{ paymentTypes: PaymentRow[] }>();

  const labels: Record<PaymentRule, string> = {
    online: t('rule-online', 'Online invoice'),
    mustCustomer: t('rule-must-customer', 'Only with a customer'),
    notSplit: t('rule-not-split', 'Pays alone'),
    requireCode: t('rule-require-code', 'Needs the customer’s code'),
    skipEbarimt: t('rule-skip-ebarimt', 'No receipt'),
  };

  return (
    <MultiPicker
      variant="outline"
      className="w-40"
      label={t('payment-rules', 'Rules')}
      placeholder={t('no-payment-rules', 'No rules')}
      options={offered.map((rule) => ({ value: rule, label: labels[rule] }))}
      values={offered.filter((rule) => row?.[rule])}
      onChange={(picked) => {
        for (const rule of offered) {
          setValue(`paymentTypes.${index}.${rule}`, picked.includes(rule), { shouldDirty: true });
        }
      }}
    />
  );
};
