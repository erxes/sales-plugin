import { IconChefHat, IconPackage } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useAtom, useAtomValue } from 'jotai';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { ACTIVE_STATUSES } from '@/lib/constants';
import { orpc } from '@/lib/orpc';
import { TillPageHeader } from '@/modules/header/TillPageHeader';
import { OrdersFilter } from '@/modules/history/OrdersFilter';
import { useOrdersFilterInput } from '@/modules/history/ordersFilterQuery';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { ListEmpty, PagedTable, uniqueRows } from '@/modules/records/PagedTable';
import { RecordSplit } from '@/modules/records/SidePanel';
import { kitchenTicketAtom, PROGRESS_FILTER_ID, showFilterAtom } from '@/store/progress.store';
import { Customize } from './Customize';
import { DoneOrders } from './DoneOrders';
import { KitchenOrderPanel } from './KitchenOrderPanel';
import { progressColumns } from './progressColumns';
import { useKitchenPanel } from './useKitchenPanel';

const PER_PAGE = 30;

const useKitchenOrders = () => {
  const filter = useOrdersFilterInput(ACTIVE_STATUSES);

  const query = useInfiniteQuery(
    orpc.orders.withItems.infiniteOptions({
      input: (page: number) => ({ ...filter, page, perPage: PER_PAGE }),
      initialPageParam: 1,
      getNextPageParam: (last, pages) =>
        pages.length * PER_PAGE < last.total ? pages.length + 1 : undefined,
    }),
  );

  const orders = uniqueRows((query.data?.pages ?? []).map((page) => page.orders));

  return { query, orders, total: query.data?.pages[0]?.total ?? 0 };
};

const KitchenToolbar = ({ loading, total }: { loading: boolean; total: number }) => {
  const showFilter = useAtomValue(showFilterAtom);

  const count = (
    <div className="whitespace-nowrap text-sm text-muted-foreground">
      {loading ? <Skeleton className="h-4 w-20" /> : `${total} захиалга бэлтгэх`}
    </div>
  );

  return (
    <div className="flex h-10 flex-none items-center border-b px-4">
      {showFilter ? (
        <OrdersFilter id={PROGRESS_FILTER_ID} statuses={ACTIVE_STATUSES}>
          {count}
        </OrdersFilter>
      ) : (
        count
      )}
    </div>
  );
};

const KitchenTicket = () => {
  const [printing, setPrinting] = useAtom(kitchenTicketAtom);

  return (
    printing && <PrintReceipt orderId={printing} kind="kitchen" onDone={() => setPrinting(null)} />
  );
};

export const ProgressPage = () => {
  useLiveOrders();

  const { query, orders, total } = useKitchenOrders();
  const [orderId, setOrderId] = useKitchenPanel();

  return (
    <>
      <TillPageHeader
        items={[{ label: 'Бэлтгэл', icon: IconPackage, to: '/progress' }]}
        toolbar={<DoneOrders />}
      >
        <Customize />
      </TillPageHeader>
      <RecordSplit
        panel={
          orderId && (
            <KitchenOrderPanel key={orderId} id={orderId} onClose={() => void setOrderId(null)} />
          )
        }
      >
        <KitchenToolbar loading={query.isLoading} total={total} />
        <PagedTable
          tableId="pos_orders_progress"
          columns={progressColumns}
          rows={orders}
          paging={query}
          stickyColumns={['more', 'number']}
          empty={
            <ListEmpty
              icon={IconChefHat}
              title="Бэлтгэх захиалга алга"
              description="Шинэ захиалга ирэхэд энд гарна"
            />
          }
        />
      </RecordSplit>
      <KitchenTicket />
    </>
  );
};
