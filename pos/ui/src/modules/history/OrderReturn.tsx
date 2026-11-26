import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BanknoteIcon, CreditCardIcon, MessageSquareTextIcon, Undo2Icon } from 'lucide-react';
import { type Control, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, toMajor, toMinor } from '@/lib/money';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { cn } from '@/lib/utils';
import { paidByType, paymentLabel } from '@/modules/payment/labels';
import {
  PANEL_INPUT_CLASS_NAME,
  PanelFormLayout,
  PanelFormRow,
} from '@/modules/record-side-panel/PanelForm';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import { OrderPanelShell, PanelAvatar, PanelLoading } from './OrderPanelShell';

const FormSchema = z.object({
  cashAmount: z.string(),
  amounts: z.array(z.object({ type: z.string(), amount: z.string() })),
  description: z.string().trim().min(1, 'Буцаалтын тайлбар оруулна уу'),
});

type Values = z.infer<typeof FormSchema>;

const AMOUNT_CLASS = cn(PANEL_INPUT_CLASS_NAME, 'tabular-nums');

const minorOf = (value: string, currency: string) => toMinor(Number(value) || 0, currency);

/** What the typed amounts still leave of the order's total. */
const ReturnOdd = ({ control, total }: { control: Control<Values>; total: number }) => {
  const { currency } = useConfig();
  const [cash, amounts] = useWatch({ control, name: ['cashAmount', 'amounts'] });

  const back = amounts.reduce(
    (sum, one) => sum + minorOf(one.amount, currency),
    minorOf(cash, currency),
  );

  return (
    <div className="text-[13px] text-muted-foreground">
      Зөрүү:{' '}
      <span className="font-semibold tabular-nums text-foreground">
        {formatMoney(total - back, currency)}
      </span>
    </div>
  );
};

/** The form's start: cash and mobile back as cash, each other type as it was paid. */
const useReturnForm = (order: Order) => {
  const { config, currency } = useConfig();
  const paid = paidByType(order.paidAmounts);
  const major = (amount: number) => String(toMajor(amount, currency));

  const types = [
    ...new Set([
      ...config.pos.paymentTypes.map((type) => type.type),
      ...paid.map((one) => one.type),
    ]),
  ];

  const form = useForm<Values>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      cashAmount: major(order.cashAmount + order.mobileAmount),
      amounts: types.map((type) => ({
        type,
        amount: major(paid.find((one) => one.type === type)?.amount ?? 0),
      })),
      description: '',
    },
  });

  return { form, types };
};

const useReturn = (onDone: () => void) => {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.orders.return.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Буцаалт амжилттай хадгалагдлаа', variant: 'success' });
        onDone();
        await Promise.all([
          refreshOrders(queryClient),
          queryClient.invalidateQueries({ queryKey: orpc.receipts.key() }),
          queryClient.invalidateQueries({ queryKey: orpc.logs.key() }),
        ]);
      },
      onError: ({ message }) => onError(message),
    }),
  );
};

/** What goes back by each way it can be paid, and why; the amounts must make up what was paid. */
const ReturnForm = ({ order, onDone }: { order: Order; onDone: () => void }) => {
  const { config, currency } = useConfig();
  const { form, types } = useReturnForm(order);
  const back = useReturn(onDone);

  // Points go back to their wallet as they were paid.
  const walletTypes = new Set(
    config.pos.paymentTypes.filter((type) => type.walletId).map((type) => type.type),
  );

  const submit = ({ cashAmount, amounts: typed, description }: Values) =>
    back.mutate({
      id: order.id,
      cashAmount: minorOf(cashAmount, currency),
      paidAmounts: typed
        .map((one) => ({ type: one.type, amount: minorOf(one.amount, currency) }))
        .filter((one) => one.amount > 0),
      description,
    });

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <PanelFormLayout
        onCancel={onDone}
        saving={back.isPending}
        saveLabel="Буцаалт хадгалах"
        summary={<ReturnOdd control={form.control} total={order.totalAmount} />}
      >
        <h3 className="flex h-7 items-center px-1 text-xs font-normal text-muted-foreground">
          Буцаах дүн
        </h3>
        <PanelFormRow icon={BanknoteIcon} label="Бэлэн мөнгө">
          <Input
            {...form.register('cashAmount')}
            type="number"
            inputMode="decimal"
            aria-label="Бэлэн мөнгө"
            className={AMOUNT_CLASS}
          />
        </PanelFormRow>
        {types.map((type, index) => (
          <PanelFormRow key={type} icon={CreditCardIcon} label={paymentLabel(config, type)}>
            <Input
              {...form.register(`amounts.${index}.amount`)}
              type="number"
              inputMode="decimal"
              aria-label={paymentLabel(config, type)}
              readOnly={walletTypes.has(type)}
              className={AMOUNT_CLASS}
            />
          </PanelFormRow>
        ))}
        <h3 className="mt-2 flex h-7 items-center px-1 text-xs font-normal text-muted-foreground">
          Тайлбар
        </h3>
        <PanelFormRow
          icon={MessageSquareTextIcon}
          label="Шалтгаан"
          required
          error={form.formState.errors.description?.message}
        >
          <Textarea
            {...form.register('description')}
            aria-label="Буцаалтын шалтгаан"
            aria-invalid={Boolean(form.formState.errors.description) || undefined}
            placeholder="Яагаад буцааж байгааг бичнэ үү"
            rows={3}
            className={cn(
              PANEL_INPUT_CLASS_NAME,
              'h-auto min-h-20 py-1.5 aria-invalid:shadow-focus-destructive',
            )}
          />
        </PanelFormRow>
      </PanelFormLayout>
    </form>
  );
};

/** Returns a paid order, an admin's to do: the order's number in the title, then the form. */
export const OrderReturn = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const { data: order } = useQuery(orpc.orders.detail.queryOptions({ input: { id } }));

  return (
    <OrderPanelShell>
      <RecordSidePanel.Header
        avatar={
          <PanelAvatar>
            <Undo2Icon className="size-4" aria-hidden="true" />
          </PanelAvatar>
        }
        title={
          <span className="flex min-w-0 items-baseline gap-2">
            Буцаалт хийх
            <span className="truncate text-xs font-normal tabular-nums text-muted-foreground">
              {order?.number}
            </span>
          </span>
        }
        onClose={onClose}
      />
      {order ? <ReturnForm key={order.id} order={order} onDone={onClose} /> : <PanelLoading />}
    </OrderPanelShell>
  );
};
