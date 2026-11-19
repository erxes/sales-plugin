import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Client } from '@sales/api';
import { useCampaignOptions } from '@/loyalty/scores/labels.ts';
import { Picker } from './Picker.tsx';
import { SettingField, TextSetting } from './SettingsFields.tsx';
import { SettingsSection } from './SettingsPage.tsx';

type PaymentType = NonNullable<
  Parameters<Client['pipelines']['update']>[0]['paymentTypes']
>[number];

/**
 * Ways to pay a pipeline's deals or a POS's orders besides cash; one may pay with a score
 * campaign's points.
 */
export const PaymentTypesEditor = ({ description }: { description: string }) => {
  const { t } = useTranslation('sales');
  // Pipelines' and POS's forms both hold `paymentTypes`.
  const { control } = useFormContext<{ paymentTypes: PaymentType[] }>();
  const campaigns = useCampaignOptions();
  const payments = useFieldArray({ control, name: 'paymentTypes' });
  // What the rows hold now: a row's remove button is named after what was typed in it.
  const rows = useWatch({ control, name: 'paymentTypes' });

  return (
    <SettingsSection
      title={t('payments', 'Payments')}
      description={description}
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
            <SettingField
              control={control}
              name={`paymentTypes.${index}.scoreCampaignId`}
              hideLabel
              label={t('pays-with-points', 'Pays with points of')}
              className="w-56"
            >
              {(field) => (
                <Picker
                  variant="outline"
                  className="w-full"
                  label={t('pays-with-points', 'Pays with points of')}
                  none={t('not-points', 'Not points')}
                  options={campaigns}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            </SettingField>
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
