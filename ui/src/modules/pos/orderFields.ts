import type { TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ORDER_STATUSES, ORDER_TYPES, useOrderStatusLabels, useOrderTypeLabels } from './labels.ts';

/** Every field the orders and their reports narrow by; the API applies them (`api/src/modules/pos/filters.ts`). */
export const useOrderFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const statusLabels = useOrderStatusLabels();
  const typeLabels = useOrderTypeLabels();
  const branches = useTeamOptions('branch');
  const departments = useTeamOptions('department');

  return [
    {
      path: 'subject.number',
      label: t('number', 'Number'),
      type: 'text',
      icon: FIELD_ICONS.number,
    },
    { path: 'subject.createdAt', label: t('taken', 'Taken'), type: 'date', icon: FIELD_ICONS.date },
    { path: 'subject.paidAt', label: t('paid', 'Paid'), type: 'date', icon: FIELD_ICONS.paid },
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: ORDER_STATUSES.map((value) => ({ value, label: statusLabels[value] })),
    },
    {
      path: 'subject.type',
      label: t('order-type', 'Order type'),
      type: 'select',
      icon: FIELD_ICONS.orderType,
      options: ORDER_TYPES.map((value) => ({ value, label: typeLabels[value] })),
    },
    {
      path: 'subject.userId',
      label: t('cashier', 'Cashier'),
      type: 'member',
      icon: FIELD_ICONS.cashier,
    },
    {
      path: 'subject.branchId',
      label: t('branch', 'Branch'),
      type: 'select',
      icon: FIELD_ICONS.branch,
      options: branches,
    },
    {
      path: 'subject.departmentId',
      label: t('department', 'Department'),
      type: 'select',
      icon: FIELD_ICONS.department,
      options: departments,
    },
    {
      path: 'subject.totalAmount',
      label: t('amount', 'Amount'),
      type: 'number',
      icon: FIELD_ICONS.amount,
    },
    {
      path: 'subject.origin',
      label: t('origin', 'Origin'),
      type: 'text',
      icon: FIELD_ICONS.origin,
    },
    { path: 'subject.slotCode', label: t('table', 'Table'), type: 'text', icon: FIELD_ICONS.table },
  ];
};
