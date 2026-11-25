import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { ArrowLeftIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { onError } from '@/components/ui/use-toast';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, toMajor, toMinor } from '@/lib/money';
import { orpc, refreshOrders } from '@/lib/orpc';
import { currentPaymentTypeAtom } from '@/store/ui.store';
import { Keys } from './Keys';

/** The amount being taken, what stays unpaid, and for cash the change to hand back. */
const AmountCard = ({
  cash,
  text,
  onText,
  left,
  change,
  onBack,
}: {
  cash: boolean;
  text: string;
  onText: (text: string) => void;
  left: number;
  change: number;
  onBack: () => void;
}) => {
  const { currency } = useConfig();

  return (
    <div className="rounded-xl border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="payment-amount" className="text-xs font-semibold text-muted-foreground">
          {cash ? 'Авсан мөнгө' : 'Төлөх дүн'}
        </label>
        <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs" onClick={onBack}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          Өөр хэлбэр
        </Button>
      </div>
      <div className="flex items-baseline gap-1 text-4xl font-black tabular-nums">
        <span className="text-muted-foreground">{currency === 'MNT' ? '₮' : currency}</span>
        <Input
          id="payment-amount"
          className="h-auto border-none p-0 text-4xl font-black shadow-none focus-visible:ring-0"
          focus={false}
          inputMode="decimal"
          value={text}
          onChange={(event) => onText(event.target.value.replace(/[^0-9.]/g, ''))}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="text-muted-foreground">
          Үлдэх: <b className="text-foreground tabular-nums">{formatMoney(left, currency)}</b>
        </span>
        {change > 0 && (
          <span className="rounded-md bg-success px-2 py-0.5 font-bold text-success-foreground tabular-nums">
            Хариулт {formatMoney(change, currency)}
          </span>
        )}
      </div>
    </div>
  );
};

/**
 * Takes an amount of the chosen payment type. Cash may be more than what is left (the change is
 * the cashier's to give); every other type pays at most what is left, and at most `max` when it
 * has one (the buyer's points). `note` says what stands behind the limit.
 */
export const PaymentEntry = ({ max, note }: { max?: number; note?: string }) => {
  const queryClient = useQueryClient();
  const [type, setType] = useAtom(currentPaymentTypeAtom);
  const { order, unpaid } = useActiveOrder();
  const { currency } = useConfig();
  const cap = Math.min(unpaid, max ?? unpaid);
  const [text, setText] = useState(String(toMajor(cap, currency)));
  const entered = toMinor(Number(text.replace(/[^0-9.]/g, '')) || 0, currency);
  const amount = Math.min(entered, cap);
  const change = type === 'cash' ? Math.max(entered - unpaid, 0) : 0;

  const pay = useMutation(
    orpc.orders.addPayment.mutationOptions({
      onSuccess: async (saved) => {
        queryClient.setQueryData(orpc.orders.detail.queryKey({ input: { id: saved.id } }), saved);
        await refreshOrders(queryClient);
        setType(null);
      },
      onError: ({ message }) => onError(message),
    }),
  );

  if (!order || !type) return null;

  const submit = () =>
    pay.mutate(
      type === 'cash'
        ? { id: order.id, cashAmount: amount }
        : type === 'mobile'
          ? { id: order.id, mobileAmount: amount }
          : { id: order.id, paidAmounts: [{ type, amount }] },
    );

  const quick = type === 'cash' ? cashSuggestions(unpaid, currency) : [];

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <AmountCard
        cash={type === 'cash'}
        text={text}
        onText={setText}
        left={unpaid - amount}
        change={change}
        onBack={() => setType(null)}
      />
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {quick.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {quick.map((value) => (
            <Button
              key={value}
              variant="outline"
              className="h-10 flex-1 bg-background font-semibold tabular-nums"
              onClick={() => setText(String(toMajor(value, currency)))}
            >
              {formatMoney(value, currency)}
            </Button>
          ))}
        </div>
      )}
      <Keys value={text} onChange={setText} />
      <Button
        size="lg"
        className="h-14 w-full rounded-lg text-base"
        loading={pay.isPending}
        onClick={submit}
        disabled={amount <= 0}
      >
        {amount > 0 ? `${formatMoney(amount, currency)} авах` : 'Дүн оруулна уу'}
      </Button>
    </div>
  );
};

/** What a cashier is likely handed for the rest: the exact sum, then it rounded up to the next notes. */
const cashSuggestions = (unpaid: number, currency: string) => {
  const major = toMajor(unpaid, currency);

  const rounded = [1000, 5000, 10_000, 20_000, 50_000, 100_000].map(
    (step) => Math.ceil(major / step) * step,
  );

  return [...new Set([major, ...rounded])]
    .filter((value) => value >= major)
    .slice(0, 4)
    .map((value) => toMinor(value, currency));
};
