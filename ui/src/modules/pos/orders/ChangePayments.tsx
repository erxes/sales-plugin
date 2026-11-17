import { IconCash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  fromAmountInput,
  InputGroup,
  PanelFormRow,
  Spinner,
  toAmountInput,
  useMoney,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { patched } from '~/lib/list.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PaymentType, PosOrderDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/** One way the order was paid, with the amount as the member types it. */
type Part = { key: string; label: string; text: string };

/** Cash, card, then each payment type of the POS or already on the order. */
const partsOf = (order: PosOrderDetail, cash: string, card: string, types: PaymentType[]) => {
  const titles = new Map(types.map((type) => [type.type, type.title]));
  const paid = new Map(order.paidAmounts.map((part) => [part.type, part.amount]));
  const keys = [...new Set([...titles.keys(), ...paid.keys()])];
  const text = (amount: number) => toAmountInput(amount, order.currency);

  return [
    { key: 'cash', label: cash, text: text(order.cashAmount) },
    { key: 'mobile', label: card, text: text(order.mobileAmount) },
    ...keys.map((key) => ({ key, label: titles.get(key) ?? key, text: text(paid.get(key) ?? 0) })),
  ];
};

/** A typed amount in the smallest unit; empty is nothing, and a typo is null. */
const amountOf = (text: string, currency: string) => {
  const typed = text.trim() || '0';
  const value = Number(typed);

  return Number.isFinite(value) && value >= 0 ? fromAmountInput(typed, currency) : null;
};

const PartRow = ({
  part,
  currency,
  error,
  onChange,
}: {
  part: Part;
  currency: string;
  error?: string;
  onChange: (text: string) => void;
}) => (
  <PanelFormRow label={part.label} icon={IconCash} htmlFor={`pay-${part.key}`} error={error}>
    <InputGroup>
      <InputGroup.Input
        id={`pay-${part.key}`}
        inputMode="decimal"
        placeholder="0"
        aria-invalid={Boolean(error)}
        value={part.text}
        onChange={(event) => onChange(event.target.value)}
      />
      <InputGroup.Addon align="end">
        <span className="text-xs text-muted-foreground">{currency}</span>
      </InputGroup.Addon>
    </InputGroup>
  </PanelFormRow>
);

/** What is left to assign, or how far past the total the parts are. */
const Balance = ({ left, currency }: { left: number; currency: string }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();

  return (
    <output
      className={left === 0 ? 'text-xs text-muted-foreground' : 'text-xs text-destructive-text'}
    >
      {left === 0
        ? t('payments-match', 'The payments add up to the total.')
        : left > 0
          ? t('payments-left', '{{amount}} left to assign', { amount: money(left, currency) })
          : t('payments-over', '{{amount}} more than the total', {
              amount: money(-left, currency),
            })}
    </output>
  );
};

/** Records how a paid order was really paid; the parts must add up to its total. */
export const ChangePayments = ({
  order,
  paymentTypes,
  onDone,
}: {
  order: PosOrderDetail;
  paymentTypes: PaymentType[];
  onDone: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { currency } = order;

  const [parts, setParts] = useState<Part[]>(() =>
    partsOf(order, t('cash', 'Cash'), t('card', 'Card'), paymentTypes),
  );

  const change = useMutation(
    orpc.posOrders.changePayments.mutationOptions(
      useMutationHandlers([orpc.posOrders.key()], onDone),
    ),
  );

  const amounts = new Map(parts.map((part) => [part.key, amountOf(part.text, currency)]));
  const typos = [...amounts.values()].some((amount) => amount === null);

  const left =
    order.totalAmount - [...amounts.values()].reduce<number>((sum, a) => sum + (a ?? 0), 0);

  const info = new Map(order.paidAmounts.map((part) => [part.type, part.info]));

  return (
    <form
      noValidate
      className="flex flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();

        if (typos || left !== 0) return;

        change.mutate({
          id: order.id,
          cashAmount: amounts.get('cash') ?? 0,
          mobileAmount: amounts.get('mobile') ?? 0,
          paidAmounts: parts
            .filter((part) => part.key !== 'cash' && part.key !== 'mobile')
            .map((part) => ({
              type: part.key,
              amount: amounts.get(part.key) ?? 0,
              info: info.get(part.key),
            }))
            .filter((part) => part.amount > 0),
        });
      }}
    >
      {parts.map((part, index) => (
        <PartRow
          key={part.key}
          part={part}
          currency={currency}
          error={
            amounts.get(part.key) === null
              ? t('amount-invalid', 'Enter an amount, like 12.50')
              : undefined
          }
          onChange={(text) => setParts(patched(parts, index, { text }))}
        />
      ))}
      <Balance left={left} currency={currency} />
      <span className="flex justify-end gap-1 pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          {t('cancel', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={typos || left !== 0 || change.isPending}>
          {change.isPending && <Spinner size="sm" />}
          {t('save', 'Save')}
        </Button>
      </span>
    </form>
  );
};
