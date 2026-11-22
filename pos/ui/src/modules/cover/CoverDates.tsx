import { zodResolver } from '@hookform/resolvers/zod';
import { format } from 'date-fns';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** The day with the time of day set. */
const at = (day: Date, time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const end = new Date(day);

  end.setHours(hours, minutes, 0, 0);

  return end;
};

const FormSchema = z
  .object({
    endDate: z.date({ error: 'Хаалт дуусах огноог сонгоно уу' }),
    time: z
      .string({ error: 'Хаалт дуусах цагийг сонгоно уу' })
      .regex(TIME, 'Хаалт дуусах цагийг зөв оруулна уу'),
  })
  .superRefine(({ endDate, time }, context) => {
    if (TIME.test(time) && at(endDate, time) > new Date()) {
      context.addIssue({
        code: 'custom',
        path: ['time'],
        message: 'Хаалт дуусах огноо, цаг одоогийн мөчөөс хэтрэхгүй байх ёстой',
      });
    }
  });

type Values = z.infer<typeof FormSchema>;

/** Where the cash-up starts and ends; fetching its amounts counts the sales up to the end. */
export const CoverDates = ({
  beginAt,
  endAt,
  disabled,
  loading,
  onFetch,
}: {
  beginAt: Date | null;
  endAt: Date | null;
  disabled: boolean;
  loading: boolean;
  onFetch: (endAt: Date) => void;
}) => {
  const end = endAt ?? new Date();

  const form = useForm<Values>({
    resolver: zodResolver(FormSchema),
    values: { endDate: end, time: format(end, 'HH:mm') },
  });

  return (
    <Form {...form}>
      <form
        onSubmit={(event) =>
          void form.handleSubmit(({ endDate, time }) => onFetch(at(endDate, time)))(event)
        }
      >
        <fieldset disabled={disabled} className="flex flex-wrap items-start gap-2">
          {beginAt && (
            <FormItem className="w-full">
              <FormLabel className="block">Эхлэх огноо</FormLabel>
              <FormControl>
                <Input disabled className="w-[250px]" value={format(beginAt, 'yyyy.MM.dd HH:mm')} />
              </FormControl>
            </FormItem>
          )}
          <FormField
            control={form.control}
            name="endDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="block">Дуусах огноо</FormLabel>
                <FormControl>
                  <DatePicker toDate={new Date()} date={field.value} setDate={field.onChange} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="time"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="block">Дуусах цаг</FormLabel>
                <FormControl>
                  <Input {...field} type="time" className="w-[200px]" min="00:00" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button className="mt-4" type="submit" loading={loading} variant="secondary">
            Хаалтын дүн татах
          </Button>
        </fieldset>
      </form>
    </Form>
  );
};
