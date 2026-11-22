import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { XIcon } from 'lucide-react';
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

/**
 * Takes an amount of the chosen payment type. Cash may be more than what is left (the change is
 * the cashier's to give); every other type pays at most what is left.
 */
export const PaymentEntry = () => {
  const queryClient = useQueryClient();
  const [type, setType] = useAtom(currentPaymentTypeAtom);
  const { order, unpaid } = useActiveOrder();
  const { currency } = useConfig();
  const [text, setText] = useState(String(toMajor(unpaid, currency)));
  const entered = toMinor(Number(text.replace(/[^0-9.]/g, '')) || 0, currency);
  const amount = Math.min(entered, unpaid);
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

  return (
    <>
      <div className="flex justify-between items-center p-1 pb-2 mb-4 border-b border-white/20">
        <div className="flex-auto">
          <div className="flex items-center text-3xl font-black mb-2">
            <span className="min-w-11 flex-none px-2">{currency === 'MNT' ? '₮' : currency}</span>
            <Input
              className="border-none px-2"
              focus={false}
              aria-label="Төлөх дүн"
              inputMode="decimal"
              value={text}
              onChange={(event) => setText(event.target.value.replace(/[^0-9.]/g, ''))}
            />
          </div>
          <span className="text-neutral-300">
            Үлдэгдэл: {formatMoney(unpaid - amount, currency)}
            {change > 0 && ` · Хариулт: ${formatMoney(change, currency)}`}
          </span>
        </div>
        <div className="flex flex-auto items-center justify-end space-x-2">
          <Button
            className="font-bold whitespace-nowrap bg-green-500 hover:bg-green-500/90"
            loading={pay.isPending}
            onClick={submit}
            disabled={amount <= 0}
          >
            Гүйлгээ хийх
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Буцах"
            className="px-2 h-8 hover:bg-slate-900 hover:text-white"
            onClick={() => setType(null)}
          >
            <XIcon className="w-4 h-4" />
          </Button>
        </div>
      </div>
      <Keys value={text} onChange={setText} />
    </>
  );
};
