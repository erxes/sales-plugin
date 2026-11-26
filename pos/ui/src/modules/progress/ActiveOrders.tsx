import { useQuery } from '@tanstack/react-query';
import { useAtom, useAtomValue } from 'jotai';
import { ChefHatIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loader } from '@/components/ui/loader';
import { ACTIVE_STATUSES } from '@/lib/constants';
import { orpc } from '@/lib/orpc';
import { filterPageState } from '@/modules/filter/filterStates';
import { useOrdersFilterInput } from '@/modules/history/ordersFilterQuery';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { columnNumberAtom, PROGRESS_FILTER_ID } from '@/store/progress.store';
import { ActiveOrder } from './ActiveOrder';

const PAGE = 10;

/** The most orders one ask takes, the hub's limit. */
const MOST = 200;

/**
 * The orders to make in the chosen columns, more on demand, live from every till. A filter change
 * shows the first page again.
 */
export const ActiveOrders = () => {
  const filter = useOrdersFilterInput(ACTIVE_STATUSES);
  const columns = useAtomValue(columnNumberAtom);
  const [pages, setPages] = useAtom(filterPageState(PROGRESS_FILTER_ID));
  const perPage = Math.min(pages * PAGE, MOST);
  // The ready order's kitchen ticket; kept here, as its card leaves the list once it is ready.
  const [printing, setPrinting] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    ...orpc.orders.withItems.queryOptions({ input: { ...filter, page: 1, perPage } }),
    placeholderData: (previous) => previous,
  });

  if (isLoading) return <Loader />;

  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;

  const byColumn = Array.from({ length: columns }, (_, column) =>
    orders.filter((_order, index) => index % columns === column),
  );

  return (
    <div className="flex flex-col gap-3 p-4">
      {orders.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-24 text-muted-foreground">
          <ChefHatIcon className="size-10" strokeWidth={1.5} aria-hidden />
          <p className="text-sm font-medium">Бэлтгэх захиалга алга</p>
        </div>
      )}
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {byColumn.map((column, index) => (
          <div className="space-y-3" key={index}>
            {column.map((order) => (
              <ActiveOrder order={order} key={order.id} onReady={setPrinting} />
            ))}
          </div>
        ))}
      </div>
      {total > orders.length && perPage < MOST && (
        <Button variant="outline" className="self-center" onClick={() => setPages(pages + 1)}>
          Цааш үзэх {orders.length}/{total}
        </Button>
      )}
      {printing && (
        <PrintReceipt orderId={printing} kind="kitchen" onDone={() => setPrinting(null)} />
      )}
    </div>
  );
};
