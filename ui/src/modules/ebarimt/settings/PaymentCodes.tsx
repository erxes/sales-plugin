import { useQuery } from '@tanstack/react-query';
import { Select, Switch } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSection } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { isOneOf, PAYMENT_CODES, useEbarimtLabels } from '@/ebarimt/labels.ts';
import type { Overrides } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Payments = Pick<Overrides, 'paymentCodes' | 'preTaxPaymentTypes'>;

const DEFAULT = 'default';

/** How each of the pipeline's payment types reaches PosAPI, and which an earlier receipt covered. */
export const PaymentCodes = ({
  pipelineId,
  value,
  onChange,
}: {
  pipelineId: string;
  value: Payments;
  onChange: (patch: Payments) => void;
}) => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));
  const types = pipeline.data?.paymentTypes ?? [];
  const codes = value.paymentCodes ?? {};
  const preTax = value.preTaxPaymentTypes ?? [];

  if (types.length === 0) return null;

  return (
    <FormSection title={t('payment-types', 'Payment types')}>
      {types.map((payment) => (
        <FormRow key={payment.type} label={payment.title} icon={FIELD_ICONS.payment}>
          <span className="flex items-center gap-3">
            <Select
              value={codes[payment.type] ?? DEFAULT}
              onValueChange={(next) => {
                const { [payment.type]: _dropped, ...rest } = codes;

                onChange({
                  paymentCodes: isOneOf(PAYMENT_CODES, next)
                    ? { ...rest, [payment.type]: next }
                    : rest,
                });
              }}
            >
              <Select.Trigger
                className="h-8 w-36"
                aria-label={t('payment-code-of', 'PosAPI payment for {{name}}', {
                  name: payment.title,
                })}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={DEFAULT}>{t('pay-by-type', 'By type')}</Select.Item>
                {PAYMENT_CODES.map((code) => (
                  <Select.Item key={code} value={code}>
                    {labels.paymentCode[code]}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
            <span className="flex items-center gap-2 text-xs">
              <Switch
                checked={preTax.includes(payment.type)}
                aria-label={t('prepaid-of', '{{name}} was receipted earlier', {
                  name: payment.title,
                })}
                onCheckedChange={(on) =>
                  onChange({
                    preTaxPaymentTypes: on
                      ? [...preTax, payment.type]
                      : preTax.filter((type) => type !== payment.type),
                  })
                }
              />
              {t('prepaid', 'Receipted earlier')}
            </span>
          </span>
        </FormRow>
      ))}
    </FormSection>
  );
};
