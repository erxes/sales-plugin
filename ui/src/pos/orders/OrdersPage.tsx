import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useOrgCurrency } from '../../lib/people.ts';
import { orpc } from '../../orpc.ts';
import { PosHeader } from '../PosHeader.tsx';
import { OrderSheet } from './OrderSheet.tsx';
import { OrdersSummary } from './OrdersSummary.tsx';
import { OrdersTable } from './OrdersTable.tsx';
import { OrdersToolbar } from './OrdersToolbar.tsx';
import { useOrderFilters } from './useOrderFilters.ts';

/** `/sales/pos/:posId/orders`: the orders a POS took, filtered, summed and opened. */
export const OrdersPage = () => {
  const { posId = '' } = useParams();
  const state = useOrderFilters();
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  const currency = useOrgCurrency();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PosHeader posId={posId} name={pos.data?.name} />
      <OrdersToolbar key={posId} state={state} />
      {currency && <OrdersSummary posId={posId} filters={state.filters} currency={currency} />}
      <OrdersTable posId={posId} filters={state.filters} onOpen={(order) => state.set({ order })} />
      {state.openOrderId && (
        <OrderSheet
          key={state.openOrderId}
          id={state.openOrderId}
          paymentTypes={pos.data?.paymentTypes ?? []}
          onClose={() => state.set({ order: null })}
        />
      )}
    </div>
  );
};
