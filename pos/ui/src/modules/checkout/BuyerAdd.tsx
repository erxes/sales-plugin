import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { type Control, useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import type { Buyer } from '@/store/order.store';

const PHONE = /^\+?[0-9\s-]{6,20}$/;

const FormSchema = z
  .object({
    lastName: z.string().trim(),
    firstName: z.string().trim().min(1, 'Нэрээ оруулна уу'),
    primaryPhone: z
      .string()
      .trim()
      .refine((phone) => !phone || PHONE.test(phone), 'Утасны дугаар буруу байна'),
    primaryEmail: z
      .string()
      .trim()
      .refine((email) => !email || z.email().safeParse(email).success, 'Имэйл буруу байна'),
  })
  .refine((values) => Boolean(values.primaryPhone || values.primaryEmail), {
    message: 'Утас эсвэл имэйлээ оруулна уу',
    path: ['primaryPhone'],
  });

type Values = z.infer<typeof FormSchema>;

/** The search becomes the field it plausibly is, as the old till prefilled. */
const prefill = (search: string): Values => {
  const value = search.trim();
  const empty = { lastName: '', firstName: '', primaryPhone: '', primaryEmail: '' };

  if (value.includes('@')) return { ...empty, primaryEmail: value };

  if (PHONE.test(value)) return { ...empty, primaryPhone: value };

  return { ...empty, firstName: value };
};

const Field = ({
  control,
  name,
  label,
  type,
}: {
  control: Control<Values>;
  name: keyof Values;
  label: string;
  type?: string;
}) => (
  <FormField
    control={control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <Input type={type} {...field} />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

const BuyerAddForm = ({
  search,
  onAdded,
  onClose,
}: {
  search: string;
  onAdded: (buyer: Buyer) => void;
  onClose: () => void;
}) => {
  const form = useForm<Values>({
    resolver: zodResolver(FormSchema),
    defaultValues: prefill(search),
  });

  const create = useMutation(
    orpc.buyers.create.mutationOptions({
      onSuccess: (buyer) => {
        toast({ variant: 'success', description: 'Хэрэглэгч бүртгэгдлээ' });
        onAdded(buyer);
      },
      onError: ({ message }) => onError(message),
    }),
  );

  const submit = ({ firstName, lastName, primaryPhone, primaryEmail }: Values) =>
    create.mutate({
      firstName,
      lastName: lastName || undefined,
      primaryPhone: primaryPhone || undefined,
      primaryEmail: primaryEmail || undefined,
    });

  return (
    <Form {...form}>
      <form
        onSubmit={(event) => void form.handleSubmit(submit)(event)}
        className="space-y-3"
        noValidate
      >
        <div className="grid grid-cols-2 gap-3">
          <Field control={form.control} name="lastName" label="Овог" />
          <Field control={form.control} name="firstName" label="Нэр" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field control={form.control} name="primaryPhone" label="Утас" type="tel" />
          <Field control={form.control} name="primaryEmail" label="Имэйл" type="email" />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Болих
          </Button>
          <Button type="submit" loading={create.isPending}>
            Бүртгэх
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
};

/** Adds a customer to erxes, starting from what the cashier searched; open while `search` is set. */
export const BuyerAdd = ({
  search,
  onAdded,
  onClose,
}: {
  search: string | null;
  onAdded: (buyer: Buyer) => void;
  onClose: () => void;
}) => (
  <Dialog open={search !== null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-2xl" onCloseAutoFocus={(event) => event.preventDefault()}>
      <DialogHeader>
        <DialogTitle>Хэрэглэгч нэмэх</DialogTitle>
      </DialogHeader>
      {search !== null && <BuyerAddForm search={search} onAdded={onAdded} onClose={onClose} />}
    </DialogContent>
  </Dialog>
);
