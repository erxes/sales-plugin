import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export const PAID = { all: undefined, paid: true, unpaid: false } as const;

export interface Filter {
  search: string;
  paid: keyof typeof PAID;
  from: string;
  to: string;
}

const isPaidFilter = (value: string): value is keyof typeof PAID => value in PAID;

/** The history's filters: number, paid or not, and the days. */
export const HistoryFilters = ({
  filter,
  onChange,
}: {
  filter: Filter;
  onChange: (filter: Filter) => void;
}) => (
  <div className="mx-4 flex flex-wrap items-center gap-2">
    <Input
      className="w-56"
      placeholder="Дугаараар хайх"
      aria-label="Дугаараар хайх"
      value={filter.search}
      onChange={(event) => onChange({ ...filter, search: event.target.value })}
    />
    <Select
      value={filter.paid}
      onValueChange={(value) => isPaidFilter(value) && onChange({ ...filter, paid: value })}
    >
      <SelectTrigger className="w-40" aria-label="Төлбөр">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Бүгд</SelectItem>
        <SelectItem value="paid">Төлөгдсөн</SelectItem>
        <SelectItem value="unpaid">Төлөгдөөгүй</SelectItem>
      </SelectContent>
    </Select>
    <Input
      className="w-40"
      type="date"
      aria-label="Эхлэх огноо"
      value={filter.from}
      onChange={(event) => onChange({ ...filter, from: event.target.value })}
    />
    <Input
      className="w-40"
      type="date"
      aria-label="Дуусах огноо"
      value={filter.to}
      onChange={(event) => onChange({ ...filter, to: event.target.value })}
    />
  </div>
);
