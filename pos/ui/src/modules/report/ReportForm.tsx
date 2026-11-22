import { zodResolver } from '@hookform/resolvers/zod';
import { useAtomValue } from 'jotai';
import { SearchIcon } from 'lucide-react';
import { type Control, useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { FacetedFilter } from '@/components/ui/faceted-filter';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfig } from '@/hooks/useConfig';
import type { ReportDateType } from '@/lib/types';
import { currentUserAtom } from '@/store/config.store';
import { TimePicker } from './TimePicker';

const DATE_TYPE_LABELS: Record<ReportDateType, string> = {
  paid: 'Төлсөн | Paid',
  created: 'Үүсгэсэн | Created',
  modified: 'Сүүлд өөрчилсөн | Modified',
  due: 'Гүйцэтгэх | Due',
  close: 'Хаагдсан | Close',
  return: 'Буцаасан | Return',
};

const isDateType = (value: unknown): value is ReportDateType =>
  typeof value === 'string' && value in DATE_TYPE_LABELS;

const Time = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Invalid time format');
const Day = z.date({ error: 'Тайлан шүүх өдрөө сонгоно уу' });

const FormSchema = z.object({
  posUserIds: z.array(z.string()),
  dateType: z.custom<ReportDateType>(isDateType),
  startDate: Day,
  startTime: Time,
  endDate: Day,
  endTime: Time,
});

type FormValues = z.infer<typeof FormSchema>;

/** What the report is asked for once the cashier presses Тайлан шүүх. */
export interface ReportFilter {
  userIds: string[];
  dateType: ReportDateType;
  from: Date;
  to: Date;
}

const at = (day: Date, time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const date = new Date(day);

  date.setHours(hours, minutes, 0, 0);

  return date;
};

/** The day and time one end of the range is at. */
const DateTimeRow = ({
  control,
  edge,
}: {
  control: Control<FormValues>;
  edge: 'start' | 'end';
}) => (
  <div className="grid md:grid-cols-2 items-end gap-y-3 gap-x-2">
    <FormField
      control={control}
      name={`${edge}Date`}
      render={({ field }) => (
        <FormItem>
          <FormLabel className="block">
            {edge === 'start' ? 'Эхлэл - Oгноо' : 'Төгсгөл - Oгноо'}
          </FormLabel>
          <FormControl>
            <DatePicker
              date={field.value}
              setDate={field.onChange}
              toDate={new Date()}
              className="w-full"
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
    <FormField
      control={control}
      name={`${edge}Time`}
      render={({ field }) => (
        <FormItem>
          <FormLabel className="block">Цаг</FormLabel>
          <FormControl>
            <TimePicker value={field.value} onChange={field.onChange} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  </div>
);

/** Which of an order's dates the range is of. */
const DateTypeField = ({ control }: { control: Control<FormValues> }) => (
  <FormField
    control={control}
    name="dateType"
    render={({ field }) => (
      <FormItem>
        <FormLabel>Огнооны төрөл</FormLabel>
        <FormControl>
          <Select
            value={field.value}
            onValueChange={(value) => isDateType(value) && field.onChange(value)}
          >
            <SelectTrigger className="col-span-2">
              <SelectValue placeholder="Ангилал сонгох" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(DATE_TYPE_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

/** The report's filter: cashiers, which date, and the range to the minute. */
export const ReportForm = ({
  onFilter,
  loading,
}: {
  onFilter: (filter: ReportFilter) => void;
  loading: boolean;
}) => {
  const { config } = useConfig();
  const currentUser = useAtomValue(currentUserAtom);

  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      posUserIds: currentUser ? [currentUser.id] : [],
      dateType: 'paid',
      startDate: new Date(),
      startTime: '00:00',
      endDate: new Date(),
      endTime: '23:59',
    },
  });

  const submit = (data: FormValues) =>
    onFilter({
      userIds: data.posUserIds,
      dateType: data.dateType,
      from: at(data.startDate, data.startTime),
      to: at(data.endDate, data.endTime),
    });

  const options = config.users.map((user) => ({ label: user.email ?? 'Unknown', value: user.id }));

  return (
    <Form {...form}>
      <form
        onSubmit={(event) => void form.handleSubmit(submit)(event)}
        className="space-y-3 w-full md:w-1/3 print:hidden"
      >
        <FormField
          control={form.control}
          name="posUserIds"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Ажилчид</FormLabel>
              <FormControl>
                <FacetedFilter
                  options={options}
                  title="Ажилчид"
                  values={field.value}
                  onSelect={field.onChange}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <DateTypeField control={form.control} />
        <DateTimeRow control={form.control} edge="start" />
        <DateTimeRow control={form.control} edge="end" />
        <Button
          type="submit"
          className="w-full"
          size="sm"
          disabled={loading}
          aria-label="Тайлан шүүх"
        >
          {!loading && <SearchIcon className="h-4 w-4 mr-1" aria-hidden="true" />}
          Тайлан шүүх
        </Button>
      </form>
    </Form>
  );
};
