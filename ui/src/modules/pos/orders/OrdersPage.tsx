import { memberQueries } from '@erxes/core-contract/client';
import { IconReceipt } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { ListFilter, PageContainer, useListFilterParams, useOpenRecord, ViewBar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EmptyState } from '~/components/States.tsx';
import { useOrgCurrency } from '~/lib/people.ts';
import { orpc } from '~/orpc.ts';
import { useOrderFields } from '@/pos/orderFields.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { OrdersSummary, useOrdersSummary } from './OrdersSummary.tsx';
import { OrdersTable } from './OrdersTable.tsx';
import { StockShortfalls } from './StockShortfalls.tsx';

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
          members={memberQueries}
          totalCount={summary.data?.count}
        />
      </ViewBar>
      <StockShortfalls posId={posId} />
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
