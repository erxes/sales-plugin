import { zodResolver } from '@hookform/resolvers/zod';
import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { SearchIcon, XIcon } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { type Control, useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { DatePickerWithRange } from '@/components/ui/date-range-picker';
import { FacetedFilter } from '@/components/ui/faceted-filter';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_STATUS_LABELS } from '@/lib/constants';
import type { OrderListInput, OrderStatus, OrderType } from '@/lib/types';

const STATUSES = Object.keys(ORDER_STATUS_LABELS).filter(
  (status): status is OrderStatus => status in ORDER_STATUS_LABELS,
);

const SORTS = {
  createdAt_desc: 'Сүүлд нэмэгдсэн',
  createdAt_asc: 'Эхэлж нэмэгдсэн',
  updatedAt_desc: 'Сүүлд өөрчилсөн',
  updatedAt_asc: 'Эхэлж өөрчилсөн',
} as const;

type Sort = keyof typeof SORTS;

/** The history at first: the last ten days, last changed first, ten a page. */
export const defaultFilter = (): OrderListInput => ({
  from: startOfDay(subDays(new Date(), 10)),
  to: endOfDay(addDays(new Date(), 1)),
  sortField: 'updatedAt',
  sortDirection: 'desc',
  page: 1,
  perPage: 10,
});

const FormSchema = z.object({
  searchValue: z.string(),
  range: z.custom<DateRange | undefined>(),
  dueRange: z.custom<DateRange | undefined>(),
  statuses: z.custom<OrderStatus[]>(),
  types: z.custom<OrderType[]>(),
  isPaid: z.enum(['all', 'paid', 'notPaid']),
  sort: z.custom<Sort>(),
  slotCode: z.string(),
  isPreExclude: z.boolean(),
});

type Values = z.infer<typeof FormSchema>;

const startValues = (): Values => ({
  searchValue: '',
  range: { from: subDays(new Date(), 10), to: addDays(new Date(), 1) },
  dueRange: undefined,
  statuses: STATUSES,
  types: [],
  isPaid: 'all',
  sort: 'updatedAt_desc',
  slotCode: 'all',
  isPreExclude: false,
});

/** The form's values as the hub's filter, from the first page. */
const filterOf = (values: Values, perPage: number): OrderListInput => ({
  search: values.searchValue || undefined,
  from: startOfDay(values.range?.from ?? subDays(new Date(), 10)),
  to: endOfDay(values.range?.to ?? new Date()),
  statuses: values.statuses,
  types: values.types.length ? values.types : undefined,
  paid: values.isPaid === 'all' ? undefined : values.isPaid === 'paid',
  slotCode: values.slotCode === 'all' ? undefined : values.slotCode,
  excludePre: values.isPreExclude,
  sortField: values.sort.startsWith('createdAt') ? 'createdAt' : 'updatedAt',
  sortDirection: values.sort.endsWith('asc') ? 'asc' : 'desc',
  dueFrom: values.dueRange?.from && startOfDay(values.dueRange.from),
  dueTo: values.dueRange?.to && endOfDay(values.dueRange.to),
  page: 1,
  perPage,
});

const RangeField = ({
  control,
  name,
  label,
}: {
  control: Control<Values>;
  name: 'range' | 'dueRange';
  label: string;
}) => (
  <FormField
    control={control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <DatePickerWithRange
            date={field.value}
            setDate={field.onChange}
            toDate={name === 'range' ? new Date() : undefined}
          />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

const SelectField = ({
  control,
  name,
  label,
  options,
}: {
  control: Control<Values>;
  name: 'sort' | 'isPaid' | 'slotCode';
  label: string;
  options: { value: string; label: string }[];
}) => (
  <FormField
    control={control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger className="col-span-2">
              <SelectValue placeholder={name === 'slotCode' ? 'Ширээ сонгох' : 'Ангилал сонгох'} />
            </SelectTrigger>
            <SelectContent className={name === 'slotCode' ? 'max-h-[200px]' : undefined}>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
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

/** Picks some of the values `options` lists; what is picked stays typed as `isValue` says. */
const FacetField = <T extends string>({
  control,
  name,
  label,
  options,
  isValue,
}: {
  control: Control<Values>;
  name: 'statuses' | 'types';
  label: string;
  options: T[];
  isValue: (value: string) => value is T;
}) => (
  <FormField
    control={control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <FacetedFilter
            options={options.map((value) => ({ label: value, value }))}
            values={field.value}
            onSelect={(values) => field.onChange(values.filter(isValue))}
          />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

const SearchField = ({ control }: { control: Control<Values> }) => (
  <FormField
    control={control}
    name="searchValue"
    render={({ field }) => (
      <FormItem>
        <FormLabel>Хайх</FormLabel>
        <FormControl>
          <Input placeholder="Хайх..." {...field} />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

const PreField = ({ control }: { control: Control<Values> }) => (
  <FormField
    control={control}
    name="isPreExclude"
    render={({ field }) => (
      <FormItem className="flex h-10 items-center gap-x-2 space-y-0">
        <FormControl>
          <Switch id="isPreExclude" checked={field.value} onCheckedChange={field.onChange} />
        </FormControl>
        <FormLabel htmlFor="isPreExclude">Урьдчилсан захиалгыг нуух</FormLabel>
        <FormMessage />
      </FormItem>
    )}
  />
);

const SORT_OPTIONS = Object.entries(SORTS).map(([value, label]) => ({ value, label }));

const PAID_OPTIONS = [
  { value: 'all', label: 'Бүгд' },
  { value: 'paid', label: 'Төлөгдсөн' },
  { value: 'notPaid', label: 'Төлөгдөөгүй' },
];

const isStatus = (value: string): value is OrderStatus => value in ORDER_STATUS_LABELS;

/** The history's filters, as the old client laid them out; Хайх asks for the first page. */
export const HistoryFilter = ({
  loading,
  perPage,
  onFilter,
}: {
  loading: boolean;
  perPage: number;
  onFilter: (filter: OrderListInput) => void;
}) => {
  const { config } = useConfig();
  const form = useForm<Values>({ resolver: zodResolver(FormSchema), defaultValues: startValues() });
  const types = config.pos.allowTypes;
  const isType = (value: string): value is OrderType => types.some((type) => type === value);

  return (
    <div className="px-4">
      <Form {...form}>
        <form
          className="grid grid-cols-1 items-end gap-x-2 gap-y-3 md:grid-cols-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => onFilter(filterOf(values, perPage)))(event)
          }
        >
          <SearchField control={form.control} />
          <RangeField control={form.control} name="range" label="Oгнооны хүрээ" />
          <FacetField
            control={form.control}
            name="statuses"
            label="Төлөв"
            options={STATUSES}
            isValue={isStatus}
          />
          <FacetField
            control={form.control}
            name="types"
            label="Төрөл"
            options={types}
            isValue={isType}
          />
          <SelectField control={form.control} name="sort" label="Эрэмблэх" options={SORT_OPTIONS} />
          <SelectField control={form.control} name="isPaid" label="Төлбөр" options={PAID_OPTIONS} />
          <SelectField
            control={form.control}
            name="slotCode"
            label="Байрлал сонгох"
            options={[
              { value: 'all', label: 'Бүгд' },
              ...config.slots.map((slot) => ({ value: slot.code, label: slot.name ?? slot.code })),
            ]}
          />
          <RangeField
            control={form.control}
            name="dueRange"
            label="Дуусах огноо /DueDate/ - ны хүрээ"
          />
          <PreField control={form.control} />
          <Button type="submit" disabled={loading} className="md:col-start-3">
            <SearchIcon className="mr-1 h-5 w-5" />
            Хайх
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={loading}
            onClick={() => {
              form.reset(startValues());
              onFilter({ ...defaultFilter(), perPage });
            }}
          >
            <XIcon className="mr-1 h-5 w-5" />
            Цэвэрлэх
          </Button>
        </form>
      </Form>
    </div>
  );
};
