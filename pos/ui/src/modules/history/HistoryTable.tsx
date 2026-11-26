import { ShoppingCartIcon } from 'lucide-react';
import { useRef } from 'react';
import type { OrderRow } from '@/lib/types';
import { RecordTable } from '@/modules/record-table/RecordTable';
import { historyColumns } from './historyColumns';

const NoOrders = () => (
  <div className="absolute inset-0 top-9 flex items-center justify-center">
    <div className="flex flex-col items-center text-center">
      <ShoppingCartIcon className="mb-6 h-12 w-12 text-zinc-400" strokeWidth={1.5} />
      <h3 className="text-base font-semibold text-foreground">Захиалга олдсонгүй</h3>
      <p className="mt-1 text-[13px] text-muted-foreground">Шүүлтүүрээ өөрчлөөд дахин хайна уу</p>
    </div>
  </div>
);

/** The orders as a record table; scrolling to its end loads the next page while there is one. */
export const HistoryTable = ({
  orders,
  loading,
  hasNextPage,
  onLoadMore,
  perPage,
}: {
  orders: OrderRow[];
  loading: boolean;
  hasNextPage: boolean;
  onLoadMore: () => void;
  perPage: number;
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  return (
    <RecordTable.Provider
      columns={historyColumns}
      data={orders}
      stickyColumns={['more', 'number']}
      tableId="pos_orders_history"
      className="h-full"
    >
      <RecordTable.Scroll ref={scrollRef}>
        <RecordTable>
          <RecordTable.Header showColumnSelector />
          <RecordTable.Body>
            {loading ? <RecordTable.RowSkeleton rows={perPage} /> : <RecordTable.RowList />}
            {!loading && hasNextPage && (
              <RecordTable.RowSkeleton rows={3} handleInView={onLoadMore} root={scrollRef} />
            )}
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.Scroll>
      {!loading && !orders.length && <NoOrders />}
    </RecordTable.Provider>
  );
};
