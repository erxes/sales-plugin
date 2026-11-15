import { IconReceipt } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EmptyState } from '~/components/States.tsx';
import { usePanel } from '~/lib/panel.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { orpc } from '~/orpc.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { OrderSheet } from './OrderSheet.tsx';
import { OrdersFilter } from './OrdersFilter.tsx';
import { OrdersSummary, useOrdersSummary } from './OrdersSummary.tsx';
import { OrdersTable } from './OrdersTable.tsx';
import { useOrderFilters } from './useOrderFilters.ts';

/** `/sales/pos/:posId/orders`: the orders a POS took, filtered, summed and opened. */
export const OrdersPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const { filters, filtered } = useOrderFilters();
  const panel = usePanel('order');
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  const summary = useOrdersSummary(posId, filters);
  const currency = useOrgCurrency();

  return (
    <PageContainer>
      <PosHeader posId={posId} name={pos.data?.name} page={t('orders', 'Orders')} />
      <OrdersFilter
        total={
          summary.data
            ? t('order-count', '{{count}} orders', { count: summary.data.count })
            : undefined
        }
      />
      <OrdersTable
        posId={posId}
        filters={filters}
        filtered={filtered}
        onOpen={panel.open}
        empty={
          <EmptyState
            icon={<IconReceipt />}
            title={t('no-orders', 'No orders yet')}
            description={t('no-orders-hint', 'Orders appear here as the POS app sends them.')}
          />
        }
      />
      {currency && summary.data && <OrdersSummary summary={summary.data} currency={currency} />}
      {panel.openId && (
        <OrderSheet
          key={panel.openId}
          id={panel.openId}
          paymentTypes={pos.data?.paymentTypes ?? []}
          onClose={panel.close}
        />
      )}
    </PageContainer>
  );
};
