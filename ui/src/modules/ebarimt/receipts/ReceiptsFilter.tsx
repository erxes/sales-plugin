import { useTranslation } from 'react-i18next';
import { DateRangeMenu, DateRangeValue } from '~/components/DateRangeMenu.tsx';
import { OptionsMenu, OptionsValue } from '~/components/filterMenus.tsx';
import { ListFilter } from '~/components/ListFilter.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CONTENT_TYPES, RECEIPT_STATUSES, useEbarimtLabels } from '@/ebarimt/labels.ts';

/** Search, status, source and the date range; the receipt count at the end. */
export const ReceiptsFilter = ({ total }: { total?: string }) => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();

  const statuses = RECEIPT_STATUSES.map((status) => ({
    value: status,
    label: labels.status[status],
  }));

  const sources = CONTENT_TYPES.map((type) => ({ value: type, label: labels.contentType[type] }));

  return (
    <ListFilter
      id="sales-receipts-filter"
      total={total}
      fields={[
        {
          key: 'status',
          label: t('status', 'Status'),
          icon: FIELD_ICONS.status,
          menu: <OptionsMenu filterKey="status" options={statuses} />,
          value: <OptionsValue filterKey="status" options={statuses} />,
        },
        {
          key: 'type',
          label: t('source', 'Source'),
          icon: FIELD_ICONS.source,
          menu: <OptionsMenu filterKey="type" options={sources} />,
          value: <OptionsValue filterKey="type" options={sources} />,
        },
        {
          key: 'date',
          label: t('date', 'Date'),
          icon: FIELD_ICONS.date,
          menu: <DateRangeMenu filterKey="date" />,
          value: <DateRangeValue filterKey="date" />,
        },
      ]}
    />
  );
};
