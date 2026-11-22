import type { DateRange } from 'react-day-picker';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { DatePickerWithRange } from '@/components/ui/date-range-picker';
import { FacetedFilter } from '@/components/ui/faceted-filter';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { OrderStatus, OrderType } from '@/lib/types';

export const SORTS = {
  createdAt_desc: 'Сүүлд нэмэгдсэн',
  createdAt_asc: 'Эхэлж нэмэгдсэн',
  updatedAt_desc: 'Сүүлд өөрчилсөн',
  updatedAt_asc: 'Эхэлж өөрчилсөн',
} as const;

/** The filter form, its fields named as the old client named them. */
export const FormSchema = z.object({
  searchValue: z.string(),
  range: z.custom<DateRange | undefined>(),
  dueRange: z.custom<DateRange | undefined>(),
  statuses: z.custom<OrderStatus[]>(),
  types: z.custom<OrderType[]>(),
  isPaid: z.enum(['all', 'paid', 'notPaid']),
  sort: z.custom<keyof typeof SORTS>(),
  slotCode: z.string(),
  isPreExclude: z.boolean(),
});

export type Values = z.infer<typeof FormSchema>;

export const RangeField = ({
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

export const SelectField = ({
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
export const FacetField = <T extends string>({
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

export const SearchField = ({ control }: { control: Control<Values> }) => (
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

export const PreField = ({ control }: { control: Control<Values> }) => (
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

export const SORT_OPTIONS = Object.entries(SORTS).map(([value, label]) => ({ value, label }));

export const PAID_OPTIONS = [
  { value: 'all', label: 'Бүгд' },
  { value: 'paid', label: 'Төлөгдсөн' },
  { value: 'notPaid', label: 'Төлөгдөөгүй' },
];
