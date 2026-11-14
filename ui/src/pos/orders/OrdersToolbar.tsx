import { useTranslation } from 'react-i18next';
import { MultiPicker, Picker } from '../../components/Picker.tsx';
import { SearchInput } from '../../components/SearchInput.tsx';
import { DateRangeFilter } from '../../components/DateRangeFilter.tsx';
import { TeamSelect } from '../../components/teamPickers.tsx';
import {
  ORDER_STATUSES,
  ORDER_TYPES,
  useOrderStatusLabels,
  useOrderTypeLabels,
} from '../labels.ts';
import type { OrderFilterState } from './useOrderFilters.ts';

/** Search by number, the days taken, status, order type, paid or not, branch and department. */
export const OrdersToolbar = ({ state }: { state: OrderFilterState }) => {
  const { t } = useTranslation('sales');
  const statuses = useOrderStatusLabels();
  const types = useOrderTypeLabels();
  const { params, set } = state;
  const common = { variant: 'outline' as const, className: 'w-auto' };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <SearchInput
        label={t('search-orders', 'Search orders')}
        value={params.get('q') ?? ''}
        onChange={(q) => set({ q })}
      />
      <DateRangeFilter
        from={params.get('from')}
        to={params.get('to')}
        placeholder={t('any-day', 'Any day')}
        onChange={(from, to) => set({ from, to })}
      />
      <MultiPicker
        {...common}
        label={t('status', 'Status')}
        placeholder={t('any-status', 'Any status')}
        values={state.filters.statuses ?? []}
        onChange={(status) => set({ status })}
        options={ORDER_STATUSES.map((status) => ({ value: status, label: statuses[status] }))}
      />
      <MultiPicker
        {...common}
        label={t('order-type', 'Order type')}
        placeholder={t('any-type', 'Any type')}
        values={state.filters.types ?? []}
        onChange={(type) => set({ type })}
        options={ORDER_TYPES.map((type) => ({ value: type, label: types[type] }))}
      />
      <Picker
        {...common}
        label={t('payment', 'Payment')}
        none={t('paid-or-not', 'Paid or not')}
        value={params.get('paid')}
        onChange={(paid) => set({ paid })}
        options={[
          { value: 'yes', label: t('paid', 'Paid') },
          { value: 'no', label: t('unpaid', 'Unpaid') },
        ]}
      />
      <TeamSelect
        {...common}
        kind="branch"
        empty={t('any-branch', 'Any branch')}
        value={params.get('branch')}
        onChange={(branch) => set({ branch })}
      />
      <TeamSelect
        {...common}
        kind="department"
        empty={t('any-department', 'Any department')}
        value={params.get('department')}
        onChange={(department) => set({ department })}
      />
    </div>
  );
};
