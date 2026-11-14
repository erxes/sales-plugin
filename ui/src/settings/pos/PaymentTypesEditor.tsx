import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { patched, without } from '../../lib/list.ts';
import type { PaymentType } from '../../lib/types.ts';

const PaymentRow = ({
  payment,
  onChange,
  onRemove,
}: {
  payment: PaymentType;
  onChange: (patch: Partial<PaymentType>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <span className="flex items-center gap-2">
      <Input
        aria-label={t('payment-code', 'Payment code')}
        placeholder={t('payment-code-example', 'Code, e.g. golomt')}
        className="h-8 w-48"
        required
        maxLength={50}
        value={payment.type}
        onChange={(event) => onChange({ type: event.target.value })}
      />
      <Input
        aria-label={t('payment-title', 'Payment title')}
        placeholder={t('payment-title-example', 'Title, e.g. Golomt card')}
        className="h-8 flex-1"
        required
        maxLength={100}
        value={payment.title}
        onChange={(event) => onChange({ title: event.target.value })}
      />
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('remove-payment', 'Remove {{name}}', { name: payment.title || payment.type })}
        onClick={onRemove}
      >
        <IconTrash className="size-4" />
      </Button>
    </span>
  );
};

/** Ways to pay besides cash and the card terminal, as the till offers them. */
export const PaymentTypesEditor = ({
  payments,
  onChange,
}: {
  payments: PaymentType[];
  onChange: (payments: PaymentType[]) => void;
}) => {
  const { t } = useTranslation('sales');
  // Rows keep a key of their own: a payment's code changes as it is typed.
  const [keys, setKeys] = useState<string[]>(() => payments.map(() => crypto.randomUUID()));

  const update = (next: PaymentType[], nextKeys: string[]) => {
    setKeys(nextKeys);
    onChange(next);
  };

  return (
    <section className="flex flex-col gap-2" aria-labelledby="pos-payments-heading">
      <h2 id="pos-payments-heading" className="text-sm font-semibold">
        {t('payments', 'Payments')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t(
          'pos-payments-hint',
          'Cash and the card terminal are always offered. Add other ways to pay, such as a bank app or a voucher.',
        )}
      </p>
      {payments.map((payment, index) => (
        <PaymentRow
          key={keys[index]}
          payment={payment}
          onChange={(patch) => onChange(patched(payments, index, patch))}
          onRemove={() => update(without(payments, index), without(keys, index))}
        />
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() =>
          update([...payments, { type: '', title: '' }], [...keys, crypto.randomUUID()])
        }
      >
        <IconPlus className="size-4" />
        {t('add-payment', 'Add payment')}
      </Button>
    </section>
  );
};
