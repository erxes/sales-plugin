import { DatePicker } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Picker } from '../../components/Picker.tsx';
import { SearchInput } from '../../components/SearchInput.tsx';
import { CONTENT_TYPES, RECEIPT_STATUSES, useEbarimtLabels } from '../labels.ts';
import type { ReceiptFilterState } from './useReceiptFilters.ts';

const pad = (value: number) => String(value).padStart(2, '0');

/** A local date as `YYYY-MM-DD`, the way the address keeps it. */
const dayOf = (date: Date | undefined) =>
  date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : null;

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
      <span className="w-60">
        <DatePicker
          mode="range"
          variant="outline"
          clearable
          allowNull
          placeholder={t('any-date', 'Any date')}
          className="h-8 justify-start font-normal"
          value={{ from, to }}
          onChange={(range) => {
            const picked =
              range && !(range instanceof Date) && !Array.isArray(range) ? range : null;

            set({ from: dayOf(picked?.from), to: dayOf(picked?.to) });
          }}
        />
      </span>
    </div>
  );
};
