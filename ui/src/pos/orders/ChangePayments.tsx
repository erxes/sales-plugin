import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toMajor, toMinor, useMoney } from '../../lib/format.ts';
import { patched } from '../../lib/list.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { PaymentType, PosOrderDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';

type Part = { key: string; label: string; amount: number };

/** Cash, card, then each payment type of the POS or already on the order. */
const partsOf = (order: PosOrderDetail, cash: string, card: string, types: PaymentType[]) => {
  const titles = new Map(types.map((type) => [type.type, type.title]));
  const paid = new Map(order.paidAmounts.map((part) => [part.type, part.amount]));
  const keys = [...new Set([...titles.keys(), ...paid.keys()])];

  return [
    { key: 'cash', label: cash, amount: order.cashAmount },
    { key: 'mobile', label: card, amount: order.mobileAmount },
    ...keys.map((key) => ({ key, label: titles.get(key) ?? key, amount: paid.get(key) ?? 0 })),
  ];
};

const PartInput = ({
  part,
  currency,
  onChange,
}: {
  part: Part;
  currency: string;
  onChange: (amount: number) => void;
}) => (
  <span className="flex items-center gap-2">
    <Label htmlFor={`pay-${part.key}`} variant="muted" className="w-32 shrink-0">
      {part.label}
    </Label>
    <span className="tabular-nums">
      <Input
        id={`pay-${part.key}`}
        type="number"
        min={0}
        step="any"
        className="h-8 w-40 text-right"
        value={toMajor(part.amount, currency)}
        onChange={(event) =>
          onChange(toMinor(Math.max(0, Number(event.target.value) || 0), currency))
        }
      />
    </span>
  </span>
);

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
  const money = useMoney();
  const { currency } = order;

  const [parts, setParts] = useState<Part[]>(() =>
    partsOf(order, t('cash', 'Cash'), t('card', 'Card'), paymentTypes),
  );

  const change = useMutation(
    orpc.posOrders.changePayments.mutationOptions(
      useMutationHandlers([orpc.posOrders.key()], onDone),
    ),
  );

  const left = order.totalAmount - parts.reduce((sum, part) => sum + part.amount, 0);
  const amountOf = (key: string) => parts.find((part) => part.key === key)?.amount ?? 0;
  const info = new Map(order.paidAmounts.map((part) => [part.type, part.info]));

  const save = () =>
    change.mutate({
      id: order.id,
      cashAmount: amountOf('cash'),
      mobileAmount: amountOf('mobile'),
      paidAmounts: parts
        .filter((part) => part.key !== 'cash' && part.key !== 'mobile' && part.amount > 0)
        .map((part) => ({ type: part.key, amount: part.amount, info: info.get(part.key) })),
    });

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {parts.map((part, index) => (
        <PartInput
          key={part.key}
          part={part}
          currency={currency}
          onChange={(amount) => setParts(patched(parts, index, { amount }))}
        />
      ))}
      <output className="text-sm text-muted-foreground">
        {left === 0
          ? t('payments-match', 'The payments add up to the total.')
          : t('payments-left', '{{amount}} left to assign', {
              amount: money(left, currency),
            })}
      </output>
      <span className="flex gap-2">
        <Button type="submit" size="sm" disabled={left !== 0 || change.isPending}>
          {change.isPending && <Spinner size="sm" />}
          {t('save', 'Save')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          {t('cancel', 'Cancel')}
        </Button>
      </span>
    </form>
  );
};
