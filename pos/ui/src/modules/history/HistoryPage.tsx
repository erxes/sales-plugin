import { useInfiniteQuery } from '@tanstack/react-query';
import { HistoryIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { orpc } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';
import { HeaderLayout, HeaderTitle } from '@/modules/header/HeaderLayout';
import { HistorySidePanel } from './HistorySidePanel';
import { HistoryTable } from './HistoryTable';
import { OrdersFilter } from './OrdersFilter';
import { useOrdersFilterInput } from './ordersFilterQuery';

const PER_PAGE = 30;

/** The filtered orders, a page at a time; an order a later page repeats is listed once. */
const useHistoryOrders = () => {
  const filter = useOrdersFilterInput();

  const query = useInfiniteQuery(
    orpc.orders.list.infiniteOptions({
      input: (page: number) => ({ ...filter, page, perPage: PER_PAGE }),
      initialPageParam: 1,
      getNextPageParam: (last, pages) =>
        pages.length * PER_PAGE < last.total ? pages.length + 1 : undefined,
    }),
  );

  const orders = new Map<string, OrderRow>();

  for (const page of query.data?.pages ?? [])
    for (const order of page.orders) if (!orders.has(order.id)) orders.set(order.id, order);

  return { ...query, orders: [...orders.values()], total: query.data?.pages[0]?.total ?? 0 };
};

const OrderCount = ({ loading, total }: { loading: boolean; total: number }) => (
  <div className="h-7 whitespace-nowrap text-[13px] font-medium leading-7 text-muted-foreground">
    {loading ? <Skeleton className="mt-1.5 inline-block h-4 w-20" /> : `${total} захиалга олдлоо`}
  </div>
);

/** The POS's orders by the filters in the URL, in a record table; a picked one opens beside it. */
export const HistoryPage = () => {
  const { orders, total, isLoading, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useHistoryOrders();

  return (
    <>
      <HeaderLayout>
        <HeaderTitle href="/history" Icon={HistoryIcon}>
          Захиалгын түүх
        </HeaderTitle>
      </HeaderLayout>
      <div className="flex min-h-0 flex-auto overflow-hidden bg-background">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-10 flex-none items-center gap-3 border-b bg-background px-4 py-1 md:pl-6 md:pr-4">
            <OrdersFilter id="orders-history">
              <OrderCount loading={isLoading} total={total} />
            </OrdersFilter>
          </div>
          <div className="min-h-0 flex-auto pb-3 pl-1 pt-3 md:pl-3 md:pr-1">
            <HistoryTable
              orders={orders}
              loading={isLoading}
              hasNextPage={hasNextPage}
              perPage={PER_PAGE}
              onLoadMore={() => {
                if (!isFetchingNextPage) void fetchNextPage();
              }}
            />
          </div>
        </div>
        <HistorySidePanel />
      </div>
    </>
  );
};
