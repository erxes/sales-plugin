import { useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { ACTIVE_STATUSES } from '@/lib/constants';
import { orpc } from '@/lib/orpc';
import type { OrderListInput } from '@/lib/types';
import { defaultFilter, HistoryFilter } from '@/modules/history/HistoryFilter';
import { HeaderLogo } from '@/modules/header/HeaderLogo';
import { HeaderMenu } from '@/modules/header/HeaderMenu';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { columnNumberAtom, showFilterAtom } from '@/store/progress.store';
import { ActiveOrder } from './ActiveOrder';
import { Customize } from './Customize';
import { DoneOrders } from './DoneOrders';

const PAGE = 10;

/** The orders to make in the chosen columns, more on demand, live from every till. */
const ActiveOrders = ({ filter }: { filter: OrderListInput }) => {
  const columns = useAtomValue(columnNumberAtom);
  const [shown, setShown] = useState(PAGE);
  // The ready order's kitchen ticket; kept here, as its card leaves the list once it is ready.
  const [printing, setPrinting] = useState<string | null>(null);

  const { data } = useQuery(
    orpc.orders.withItems.queryOptions({ input: { ...filter, page: 1, perPage: shown } }),
  );

  if (!data) return null;

  const byColumn = Array.from({ length: columns }, (_, column) =>
    data.orders.filter((_order, index) => index % columns === column),
  );

  return (
    <div
      className="mx-4 my-3 grid flex-auto gap-3"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {byColumn.map((orders, column) => (
        <div className="space-y-3" key={column}>
          {orders.map((order) => (
            <ActiveOrder order={order} key={order.id} onReady={setPrinting} />
          ))}
        </div>
      ))}
      {data.total > data.orders.length && (
        <Button className="my-1" onClick={() => setShown(shown + PAGE)}>
          Цааш үзэх {data.orders.length}/{data.total}
        </Button>
      )}
      {printing && (
        <PrintReceipt orderId={printing} kind="kitchen" onDone={() => setPrinting(null)} />
      )}
    </div>
  );
};

/** The kitchen screen: its own header with the ready orders, an optional filter, the orders. */
export const ProgressPage = () => {
  useLiveOrders();

  const showFilter = useAtomValue(showFilterAtom);

  const [filter, setFilter] = useState<OrderListInput>(() => ({
    ...defaultFilter(),
    statuses: ACTIVE_STATUSES,
  }));

  return (
    <>
      <header className="flex flex-none items-center border-b px-4 py-3 print:hidden">
        <div className="flex w-auto flex-none items-center space-x-2">
          <HeaderMenu />
          <HeaderLogo />
        </div>
        <div className="flex flex-auto items-center gap-1 overflow-hidden pl-4">
          <div className="flex-auto overflow-hidden">
            <DoneOrders />
          </div>
          <Customize />
        </div>
      </header>
      <div className="flex-auto overflow-hidden">
        <ScrollArea className="h-full">
          <Collapsible open={showFilter}>
            <CollapsibleContent className="pt-3">
              <HistoryFilter
                loading={false}
                perPage={PAGE}
                statuses={ACTIVE_STATUSES}
                onFilter={setFilter}
              />
            </CollapsibleContent>
          </Collapsible>
          <ActiveOrders filter={filter} />
        </ScrollArea>
      </div>
    </>
  );
};
