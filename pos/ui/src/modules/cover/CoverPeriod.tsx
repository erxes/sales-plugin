import { zodResolver } from '@hookform/resolvers/zod';
import { format } from 'date-fns';
import { CalendarIcon, ClockIcon, HistoryIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Form, FormControl, FormField, FormItem, FormLabel } from '@/components/ui/form';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDate } from '@/lib/dates';
import { PanelField } from '@/modules/record-side-panel/PanelField';
import { PanelSection } from '@/modules/record-side-panel/PanelSection';

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const valueClass =
  'flex h-7 w-full items-center rounded-sm bg-transparent px-2 text-xs tabular-nums outline-hidden transition-[color,box-shadow,background-color] hover:bg-accent focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent';

/** The day with the time of day set. */
const at = (day: Date, time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const end = new Date(day);

  end.setHours(hours, minutes, 0, 0);

  return end;
};

/** The end picked: not past now, and after where the cash-up starts when that is known. */
const periodSchema = (beginAt: Date | null) =>
  z
    .object({
      endDate: z.date({ error: 'Хаалт дуусах огноог сонгоно уу' }),
      time: z
        .string({ error: 'Хаалт дуусах цагийг сонгоно уу' })
        .regex(TIME, 'Хаалт дуусах цагийг зөв оруулна уу'),
    })
    .superRefine(({ endDate, time }, context) => {
      if (!TIME.test(time)) return;

      const end = at(endDate, time);

      if (end > new Date())
        context.addIssue({
          code: 'custom',
          path: ['time'],
          message: 'Хаалт дуусах огноо, цаг одоогийн мөчөөс хэтрэхгүй байх ёстой',
        });
      else if (beginAt && end <= beginAt)
        context.addIssue({
          code: 'custom',
          path: ['time'],
          message: `Дуусах цаг эхлэх цагаас (${formatDate(beginAt)}) хойш байх ёстой`,
        });
    });

type Period = z.infer<ReturnType<typeof periodSchema>>;

/** The end's day, picked on a calendar up to today. */
const EndDay = ({
  value,
  onChange,
  disabled,
}: {
  value: Date;
  onChange: (day: Date) => void;
  disabled: boolean;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <button type="button" disabled={disabled} className={valueClass}>
            {format(value, 'yyyy.MM.dd')}
          </button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          selected={value}
          defaultMonth={value}
          disabled={{ after: new Date() }}
          onSelect={(next) => {
            if (next) onChange(next);

            setOpen(false);
          }}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
};

const FetchButton = ({ loading }: { loading: boolean }) => (
  <Button
    className="mt-1 h-7 w-full gap-1.5 rounded text-xs font-medium"
    type="submit"
    loading={loading}
    variant="outline"
  >
    {!loading && <RefreshCwIcon className="size-3.5" aria-hidden="true" />}
    Хаалтын дүн татах
  </Button>
);

/**
 * Where the cash-up starts and ends. Fetching its amounts has the hub count the sales up to the
 * end; the start is the hub's, from the cashier's cash-up before.
 */
export const CoverPeriod = ({
  beginAt,
  endAt,
  locked,
  loading,
  onFetch,
}: {
  beginAt: Date | null;
  endAt: Date | null;
  locked: boolean;
  loading: boolean;
  onFetch: (endAt: Date) => void;
}) => {
  const [openedAt] = useState(() => new Date());
  const end = endAt ?? openedAt;

  const form = useForm<Period>({
    resolver: zodResolver(periodSchema(beginAt)),
    values: { endDate: end, time: format(end, 'HH:mm') },
  });

  const { errors } = form.formState;
  const error = errors.endDate?.message ?? errors.time?.message;

  return (
    <Form {...form}>
      <form
        onSubmit={(event) =>
          void form.handleSubmit(({ endDate, time }) => onFetch(at(endDate, time)))(event)
        }
      >
        <PanelSection title="Хугацаа" nested>
          <PanelField icon={HistoryIcon} label="Эхлэх">
            <span className="tabular-nums">
              {beginAt ? formatDate(beginAt) : 'Дүн татахад тодорхойлогдоно'}
            </span>
          </PanelField>
          <FormField
            control={form.control}
            name="endDate"
            render={({ field }) => (
              <FormItem className="space-y-0">
                <FormLabel className="sr-only">Дуусах огноо</FormLabel>
                <PanelField icon={CalendarIcon} label="Дуусах огноо" bare>
                  <EndDay value={field.value} onChange={field.onChange} disabled={locked} />
                </PanelField>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="time"
            render={({ field }) => (
              <FormItem className="space-y-0">
                <FormLabel className="sr-only">Дуусах цаг</FormLabel>
                <PanelField icon={ClockIcon} label="Дуусах цаг" bare>
                  <FormControl>
                    <input {...field} type="time" disabled={locked} className={valueClass} />
                  </FormControl>
                </PanelField>
              </FormItem>
            )}
          />
          {error && (
            <p role="alert" className="px-1 text-xs font-medium text-destructive">
              {error}
            </p>
          )}
          {!locked && <FetchButton loading={loading} />}
        </PanelSection>
      </form>
    </Form>
  );
};
