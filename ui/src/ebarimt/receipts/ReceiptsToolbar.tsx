import { useTranslation } from 'react-i18next';
import { DateRangeFilter } from '../../components/DateRangeFilter.tsx';
import { Picker } from '../../components/Picker.tsx';
import { SearchInput } from '../../components/SearchInput.tsx';
import { CONTENT_TYPES, RECEIPT_STATUSES, useEbarimtLabels } from '../labels.ts';
import type { ReceiptFilterState } from './useReceiptFilters.ts';

/** Search, status, source and the date range. */
export const ReceiptsToolbar = ({ state }: { state: ReceiptFilterState }) => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();
  const { filters, from, to, set } = state;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <SearchInput
        label={t('search-receipts', 'Search receipts')}
        value={filters.search ?? ''}
        onChange={(value) => set({ q: value })}
      />
      <Picker
        variant="outline"
        className="w-auto"
        label={t('status', 'Status')}
        none={t('any-status', 'Any status')}
        value={filters.status ?? null}
        onChange={(status) => set({ status })}
        options={RECEIPT_STATUSES.map((status) => ({
          value: status,
          label: labels.status[status],
        }))}
      />
      <Picker
        variant="outline"
        className="w-auto"
        label={t('source', 'Source')}
        none={t('any-source', 'Any source')}
        value={filters.contentType ?? null}
        onChange={(type) => set({ type })}
        options={CONTENT_TYPES.map((type) => ({ value: type, label: labels.contentType[type] }))}
      />
      <DateRangeFilter
        from={from}
        to={to}
        placeholder={t('any-date', 'Any date')}
        onChange={(start, end) => set({ from: start, to: end })}
      />
    </div>
  );
};
