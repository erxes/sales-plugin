import { useQuery } from '@tanstack/react-query';
import { Select, Switch } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, PlainField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { isOneOf, PAYMENT_CODES, useEbarimtLabels } from '@/ebarimt/labels.ts';
import type { Overrides } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Payments = Pick<Overrides, 'paymentCodes' | 'preTaxPaymentTypes'>;

const DEFAULT = 'default';

/** How each of the pipeline's payment types reaches PosAPI, and which an earlier receipt covered. */
export const PaymentCodes = ({ pipelineId }: { pipelineId: string }) => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();
  const { control, setValue } = useFormContext<Payments>();

  const [paymentCodes, preTaxPaymentTypes] = useWatch({
    control,
    name: ['paymentCodes', 'preTaxPaymentTypes'],
  });

  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));
  const types = pipeline.data?.paymentTypes ?? [];
  const codes = paymentCodes ?? {};
  const preTax = preTaxPaymentTypes ?? [];
  const dirty = { shouldDirty: true };

  if (types.length === 0) return null;

  return (
    <SettingsSection
      title={t('payment-types', 'Payment types')}
      description={t(
        'payment-types-hint',
        "How each of the pipeline's payment types reaches PosAPI, and which an earlier receipt covered.",
      )}
    >
      <FieldGrid>
        {types.map((payment) => (
          <PlainField key={payment.type} label={payment.title}>
            <span className="flex items-center gap-3">
              <Select
                value={codes[payment.type] ?? DEFAULT}
                onValueChange={(next) => {
                  const { [payment.type]: _dropped, ...rest } = codes;

                  setValue(
                    'paymentCodes',
                    isOneOf(PAYMENT_CODES, next) ? { ...rest, [payment.type]: next } : rest,
                    dirty,
                  );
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
                    setValue(
                      'preTaxPaymentTypes',
                      on
                        ? [...preTax, payment.type]
                        : preTax.filter((type) => type !== payment.type),
                      dirty,
                    )
                  }
                />
                {t('prepaid', 'Receipted earlier')}
              </span>
            </span>
          </PlainField>
        ))}
      </FieldGrid>
    </SettingsSection>
  );
};
