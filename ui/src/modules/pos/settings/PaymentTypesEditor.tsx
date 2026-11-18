import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PosValues } from './posDraft.ts';

/** Ways to pay besides cash and the card terminal, as the till offers them. */
export const PaymentTypesEditor = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const payments = useFieldArray({ control, name: 'paymentTypes' });
  // What the rows hold now: a row's remove button is named after what was typed in it.
  const rows = useWatch({ control, name: 'paymentTypes' });

  return (
    <SettingsSection
      title={t('payments', 'Payments')}
      description={t(
        'pos-payments-hint',
        'Cash and the card terminal are always offered. Add other ways to pay, such as a bank app or a voucher.',
      )}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => payments.append({ type: '', title: '' })}
        >
          <IconPlus className="size-4" />
          {t('add-payment', 'Add payment')}
        </Button>
      }
    >
      {payments.fields.map((payment, index) => {
        const row = rows?.[index];

        return (
          <div key={payment.id} className="flex items-start gap-2">
            <TextSetting
              control={control}
              name={`paymentTypes.${index}.type`}
              hideLabel
              label={t('payment-code', 'Payment code')}
              placeholder={t('payment-code-example', 'Code, e.g. golomt')}
              className="w-48"
            />
            <TextSetting
              control={control}
              name={`paymentTypes.${index}.title`}
              hideLabel
              label={t('payment-title', 'Payment title')}
              placeholder={t('payment-title-example', 'Title, e.g. Golomt card')}
              className="flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('remove-payment', 'Remove {{name}}', {
                name: row?.title || row?.type || t('payment-n', 'Payment {{n}}', { n: index + 1 }),
              })}
              onClick={() => payments.remove(index)}
            >
              <IconTrash className="size-4" />
            </Button>
          </div>
        );
      })}
    </SettingsSection>
  );
};
