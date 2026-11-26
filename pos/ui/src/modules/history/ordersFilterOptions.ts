import {
  ArmchairIcon,
  ArrowUpDownIcon,
  CalendarClockIcon,
  CalendarIcon,
  CreditCardIcon,
  ListChecksIcon,
  type LucideIcon,
  TagIcon,
} from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import type { OrderStatus } from '@/lib/types';
import type { FilterOption } from '@/modules/filter/FilterSelect';
import { SORTS } from './ordersFilterQuery';

export const FILTER_LABELS = {
  statuses: 'Төлөв',
  types: 'Төрөл',
  sort: 'Эрэмбэлэх',
  isPaid: 'Төлбөр',
  slotCode: 'Байрлал',
  isPreExclude: 'Урьдчилсан захиалгыг нуух',
  created: 'Огнооны хүрээ',
  due: 'Дуусах огноо',
};

type SelectField = 'statuses' | 'types' | 'sort' | 'isPaid' | 'slotCode';

/** The one-of-many filters, in the order the popover lists them. */
export const SELECT_FIELDS: { key: SelectField; icon: LucideIcon }[] = [
  { key: 'statuses', icon: ListChecksIcon },
  { key: 'types', icon: TagIcon },
  { key: 'sort', icon: ArrowUpDownIcon },
  { key: 'isPaid', icon: CreditCardIcon },
  { key: 'slotCode', icon: ArmchairIcon },
];

export const DATE_FIELDS: { key: 'created' | 'due'; icon: LucideIcon }[] = [
  { key: 'created', icon: CalendarIcon },
  { key: 'due', icon: CalendarClockIcon },
];

const PAID_OPTIONS: FilterOption[] = [
  { value: 'paid', label: 'Төлөгдсөн' },
  { value: 'notPaid', label: 'Төлөгдөөгүй' },
];

const SORT_OPTIONS: FilterOption[] = Object.entries(SORTS).map(([value, sort]) => ({
  value,
  label: sort.label,
}));

/** Each select filter's options: the statuses the page shows, the POS's types and tables. */
export const useOrdersFilterOptions = (
  statuses: OrderStatus[],
): Record<SelectField, FilterOption[]> => {
  const { config } = useConfig();

  return {
    statuses: statuses.map((status) => ({ value: status, label: ORDER_STATUS_LABELS[status] })),
    types: config.pos.allowTypes.map((type) => ({ value: type, label: ORDER_TYPE_LABELS[type] })),
    sort: SORT_OPTIONS,
    isPaid: PAID_OPTIONS,
    slotCode: config.slots.map((slot) => ({ value: slot.code, label: slot.name ?? slot.code })),
  };
};
