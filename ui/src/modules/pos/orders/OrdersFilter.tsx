import { useTranslation } from 'react-i18next';
import { DateRangeMenu, DateRangeValue } from '~/components/DateRangeMenu.tsx';
import { OptionsMenu, OptionsValue, TeamsMenu, TeamsValue } from '~/components/filterMenus.tsx';
import { ListFilter } from '~/components/ListFilter.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import {
  ORDER_STATUSES,
  ORDER_TYPES,
  useOrderStatusLabels,
  useOrderTypeLabels,
} from '@/pos/labels.ts';

/** Search by number, the days taken, status, order type, paid or not, branch and department. */
export const OrdersFilter = ({ total }: { total?: string }) => {
  const { t } = useTranslation('sales');
  const statusLabels = useOrderStatusLabels();
  const typeLabels = useOrderTypeLabels();
  const statuses = ORDER_STATUSES.map((status) => ({ value: status, label: statusLabels[status] }));
  const types = ORDER_TYPES.map((type) => ({ value: type, label: typeLabels[type] }));

  const paid = [
    { value: 'yes', label: t('paid', 'Paid') },
    { value: 'no', label: t('unpaid', 'Unpaid') },
  ];

  return (
    <ListFilter
      id="sales-orders-filter"
      total={total}
      fields={[
        {
          key: 'date',
          label: t('taken', 'Taken'),
          icon: FIELD_ICONS.date,
          menu: <DateRangeMenu filterKey="date" />,
          value: <DateRangeValue filterKey="date" />,
        },
        {
          key: 'status',
          label: t('status', 'Status'),
          icon: FIELD_ICONS.status,
          menu: <OptionsMenu filterKey="status" options={statuses} multiple />,
          value: <OptionsValue filterKey="status" options={statuses} />,
        },
        {
          key: 'type',
          label: t('order-type', 'Order type'),
          icon: FIELD_ICONS.orderType,
          menu: <OptionsMenu filterKey="type" options={types} multiple />,
          value: <OptionsValue filterKey="type" options={types} />,
        },
        {
          key: 'paid',
          label: t('payment', 'Payment'),
          icon: FIELD_ICONS.paid,
          menu: <OptionsMenu filterKey="paid" options={paid} />,
          value: <OptionsValue filterKey="paid" options={paid} />,
        },
        {
          key: 'branch',
          label: t('branch', 'Branch'),
          icon: FIELD_ICONS.branch,
          menu: <TeamsMenu filterKey="branch" kind="branch" />,
          value: <TeamsValue filterKey="branch" kind="branch" />,
        },
        {
          key: 'department',
          label: t('department', 'Department'),
          icon: FIELD_ICONS.department,
          menu: <TeamsMenu filterKey="department" kind="department" />,
          value: <TeamsValue filterKey="department" kind="department" />,
        },
      ]}
    />
  );
};
