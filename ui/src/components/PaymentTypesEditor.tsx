import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { WalletPayments } from '@/loyalty/settings/WalletPayments.tsx';
import { moneyRules, PaymentRulesPicker, type PaymentRow } from './PaymentRulesPicker.tsx';
import { TextSetting } from './SettingsFields.tsx';
import { SettingsSection } from './SettingsPage.tsx';

/** A way to pay with money: its code, its title, its rules. */
const MoneyRow = ({
  index,
  row,
  online,
  onRemove,
}: {
  index: number;
  row: PaymentRow | undefined;
  online: boolean;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<{ paymentTypes: PaymentRow[] }>();

  return (
    <div className="flex items-start gap-2">
      <TextSetting
        control={control}
        name={`paymentTypes.${index}.type`}
        hideLabel
        label={t('payment-code', 'Payment code')}
        placeholder={t('payment-code-example', 'Code, e.g. golomt')}
        className="w-32"
      />
      <TextSetting
        control={control}
        name={`paymentTypes.${index}.title`}
        hideLabel
        label={t('payment-title', 'Payment title')}
        placeholder={t('payment-title-example', 'Title, e.g. Golomt card')}
        className="min-w-32 flex-1"
      />
      <TextSetting
        control={control}
        name={`paymentTypes.${index}.config`}
        blank="undefined"
        hideLabel
        label={t('payment-config', 'Payment settings')}
        placeholder={t('payment-config-example', 'Settings, e.g. {"preTax": true}')}
        className="w-56"
      />
      <PaymentRulesPicker index={index} row={row} offered={moneyRules(online)} />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-payment', 'Remove {{name}}', {
          name: row?.title || row?.type || t('payment-n', 'Payment {{n}}', { n: index + 1 }),
        })}
        onClick={onRemove}
      >
        <IconTrash className="size-4" />
      </Button>
    </div>
  );
};

/**
 * Ways to pay a pipeline's deals or a POS's orders besides cash, each may follow rules, and the
 * loyalty wallets they may pay from. `online` offers paying by core's invoices, which only deals
 * do; `walletOwners` are whose points the sales pay with.
 */
export const PaymentTypesEditor = ({
  description,
  online = false,
  walletOwners = ['customer'],
}: {
  description: string;
  online?: boolean;
  walletOwners?: LoyaltyWallet['ownerType'][];
}) => {
  const { t } = useTranslation('sales');
  // Pipelines' and POS's forms both hold `paymentTypes`.
  const { control } = useFormContext<{ paymentTypes: PaymentRow[] }>();
  const payments = useFieldArray({ control, name: 'paymentTypes' });
  // What the rows hold now: a row's remove button is named after what was typed in it.
  const rows = useWatch({ control, name: 'paymentTypes' }) ?? [];

  return (
    <SettingsSection
      title={t('payment-types', 'Payment types')}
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
      {payments.fields.map((payment, index) =>
        // A wallet's row is set under Pay with points.
        rows[index]?.walletId ? null : (
          <MoneyRow
            key={payment.id}
            index={index}
            row={rows[index]}
            online={online}
            onRemove={() => payments.remove(index)}
          />
        ),
      )}
      <WalletPayments
        rows={rows}
        ownerTypes={walletOwners}
        onChange={(walletRows) =>
          payments.replace([...rows.filter((row) => !row.walletId), ...walletRows])
        }
      />
    </SettingsSection>
  );
};
