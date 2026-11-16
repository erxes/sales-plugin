import { IconReceipt } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  ListFilter,
  PageContainer,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EmptyState } from '~/components/States.tsx';
import { useTeamOptions } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { orpc } from '~/orpc.ts';
import {
  ORDER_STATUSES,
  ORDER_TYPES,
  useOrderStatusLabels,
  useOrderTypeLabels,
} from '@/pos/labels.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { OrdersSummary, useOrdersSummary } from './OrdersSummary.tsx';
import { OrdersTable } from './OrdersTable.tsx';

/** Every field the orders narrow by; the API applies them (`api/src/modules/pos/filters.ts`). */
const useOrderFields = (): TListFilterField[] => {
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

/** `/sales/pos/:posId/orders`: the orders a POS took, filtered and summed; each opens in core's panel. */
export const OrdersPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const { open } = useOpenRecord();
  const filters = useListFilterParams();
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  const summary = useOrdersSummary(posId, filters);
  const currency = useOrgCurrency();

  return (
    <PageContainer>
      <PosHeader posId={posId} name={pos.data?.name} page={t('orders', 'Orders')} />
      <ViewBar recordType={POS_ORDER_TYPE} allLabel={t('all-orders', 'All orders')}>
        <ListFilter
          id="sales-pos-orders"
          recordType={POS_ORDER_TYPE}
          fields={useOrderFields()}
          totalCount={summary.data?.count}
        />
      </ViewBar>
      <OrdersTable
        posId={posId}
        filters={filters}
        filtered={Boolean(filters.filter || filters.search)}
        onOpen={(id) => open({ contentType: POS_ORDER_TYPE, contentId: id })}
        empty={
          <EmptyState
            icon={<IconReceipt />}
            title={t('no-orders', 'No orders yet')}
            description={t('no-orders-hint', 'Orders appear here as the POS app sends them.')}
          />
        }
      />
      {currency && summary.data && <OrdersSummary summary={summary.data} currency={currency} />}
    </PageContainer>
  );
};
