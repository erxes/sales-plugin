import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Control, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { onError } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, toMajor, toMinor } from '@/lib/money';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';

const FormSchema = z.object({
  cashAmount: z.string(),
  amounts: z.record(z.string(), z.string()),
  description: z.string().trim().min(1, 'Буцаалтын тайлбар оруулна уу'),
});

type Values = z.infer<typeof FormSchema>;

/** What the typed amounts still leave of the order's total. */
const ReturnOdd = ({ control, total }: { control: Control<Values>; total: number }) => {
  const { currency } = useConfig();
  const [cash, amounts] = useWatch({ control, name: ['cashAmount', 'amounts'] });

  const back = [cash, ...Object.values(amounts)].reduce(
    (sum, value) => sum + toMinor(Number(value) || 0, currency),
    0,
  );

  return <div className="font-semibold">Зөрүү: {formatMoney(total - back, currency)}</div>;
};

const AmountField = ({
  control,
  name,
  label,
  readOnly = false,
}: {
  control: Control<Values>;
  name: 'cashAmount' | `amounts.${string}`;
  label: string;
  /** Points go back to their wallet as they were paid. */
  readOnly?: boolean;
}) => (
  <FormField
    control={control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <Input {...field} type="number" readOnly={readOnly} />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

/** Cash, each payment type, and why it goes back. */
const AmountFields = ({ control }: { control: Control<Values> }) => {
  const { config } = useConfig();

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <AmountField control={control} name="cashAmount" label="Cash" />
        {config.pos.paymentTypes.map((type) => (
          <AmountField
            key={type.type}
            control={control}
            name={`amounts.${type.type}`}
            label={type.title}
            readOnly={Boolean(type.walletId)}
          />
        ))}
      </div>
      <FormField
        control={control}
        name="description"
        render={({ field }) => (
          <FormItem className="pt-3">
            <FormLabel>Буцаалтын тайлбар</FormLabel>
            <FormControl>
              <Textarea {...field} placeholder="Яагаад буцааж байгааг тайлбарлана уу" rows={3} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
};

/** What goes back by each way it was paid, and why. */
const ReturnForm = ({ order, onDone }: { order: OrderRow; onDone: () => void }) => {
  const { config, currency } = useConfig();
  const queryClient = useQueryClient();
  const major = (amount: number) => String(toMajor(amount, currency));

  const paidBy = (type: string) =>
    order.paidAmounts.filter((one) => one.type === type).reduce((sum, one) => sum + one.amount, 0);

  const form = useForm<Values>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      cashAmount: major(order.cashAmount + order.mobileAmount),
      amounts: Object.fromEntries(
        config.pos.paymentTypes.map((type) => [type.type, major(paidBy(type.type))]),
      ),
      description: '',
    },
  });

  const back = useMutation(
    orpc.orders.return.mutationOptions({
      onSuccess: async () => {
        onDone();
        await refreshOrders(queryClient);
      },
      onError: ({ message }) => {
        onError(message);
        onDone();
      },
    }),
  );

  const submit = ({ cashAmount, amounts, description }: Values) =>
    back.mutate({
      id: order.id,
      cashAmount: toMinor(Number(cashAmount) || 0, currency),
      paidAmounts: Object.entries(amounts)
        .map(([type, amount]) => ({ type, amount: toMinor(Number(amount) || 0, currency) }))
        .filter((one) => one.amount > 0),
      description,
    });

  return (
    <Form {...form}>
      <form onSubmit={(event) => void form.handleSubmit(submit)(event)}>
        <AmountFields control={form.control} />
        <AlertDialogFooter className="items-center pt-4 sm:justify-between">
          <ReturnOdd control={form.control} total={order.totalAmount} />
          <div className="flex items-center gap-2">
            <AlertDialogCancel asChild>
              <Button className="px-6 font-semibold" type="button" variant="outline">
                Болих
              </Button>
            </AlertDialogCancel>
            <Button className="font-semibold" type="submit" loading={back.isPending}>
              Буцаалт хадгалах
            </Button>
          </div>
        </AlertDialogFooter>
      </form>
    </Form>
  );
};

/** Returns a paid order: its number in the title, then the return's form. */
export const OrderReturn = ({
  order,
  open,
  onOpenChange,
}: {
  order: OrderRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle className="flex items-center justify-between">
          <span>Буцаалт хийх</span>
          {order.number}
        </AlertDialogTitle>
      </AlertDialogHeader>
      {open && <ReturnForm order={order} onDone={() => onOpenChange(false)} />}
    </AlertDialogContent>
  </AlertDialog>
);
