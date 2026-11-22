import { zodResolver } from '@hookform/resolvers/zod';
import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { SearchIcon, XIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_STATUS_LABELS } from '@/lib/constants';
import type { OrderListInput, OrderStatus, OrderType } from '@/lib/types';
import {
  FacetField,
  FormSchema,
  PAID_OPTIONS,
  PreField,
  RangeField,
  SearchField,
  SelectField,
  SORT_OPTIONS,
  type Values,
} from './HistoryFilterFields';

const STATUSES = Object.keys(ORDER_STATUS_LABELS).filter(
  (status): status is OrderStatus => status in ORDER_STATUS_LABELS,
);

/** The history at first: the last ten days, last changed first, ten a page. */
export const defaultFilter = (): OrderListInput => ({
  from: startOfDay(subDays(new Date(), 10)),
  to: endOfDay(addDays(new Date(), 1)),
  sortField: 'updatedAt',
  sortDirection: 'desc',
  page: 1,
  perPage: 10,
});

const startValues = (statuses: OrderStatus[]): Values => ({
  searchValue: '',
  range: { from: subDays(new Date(), 10), to: addDays(new Date(), 1) },
  dueRange: undefined,
  statuses,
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

/** Хайх, and Цэвэрлэх back to the start. */
const FilterButtons = ({ loading, onClear }: { loading: boolean; onClear: () => void }) => (
  <>
    <Button type="submit" disabled={loading} className="md:col-start-3">
      <SearchIcon className="mr-1 h-5 w-5" />
      Хайх
    </Button>
    <Button type="button" variant="secondary" disabled={loading} onClick={onClear}>
      <XIcon className="mr-1 h-5 w-5" />
      Цэвэрлэх
    </Button>
  </>
);

const isStatus = (value: string): value is OrderStatus => value in ORDER_STATUS_LABELS;

/**
 * The order filters, as the old client laid them out; Хайх asks for the first page. `statuses`
 * limits the ones offered, as the kitchen screen does.
 */
export const HistoryFilter = ({
  loading,
  perPage,
  statuses = STATUSES,
  onFilter,
}: {
  loading: boolean;
  perPage: number;
  statuses?: OrderStatus[];
  onFilter: (filter: OrderListInput) => void;
}) => {
  const { config } = useConfig();

  const form = useForm<Values>({
    resolver: zodResolver(FormSchema),
    defaultValues: startValues(statuses),
  });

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
            options={statuses}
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
          <FilterButtons
            loading={loading}
            onClear={() => {
              form.reset(startValues(statuses));
              onFilter({
                ...defaultFilter(),
                statuses: statuses === STATUSES ? undefined : statuses,
                perPage,
              });
            }}
          />
        </form>
      </Form>
    </div>
  );
};
