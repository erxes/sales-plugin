import { useQuery } from '@tanstack/react-query';
import { HistoryIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ScrollArea } from '@/components/ui/scroll-area';
import { orpc } from '@/lib/orpc';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { defaultFilter, HistoryFilter } from './HistoryFilter';
import { HistoryPagination } from './HistoryPagination';
import { HistoryTable } from './HistoryTable';
import { OrderDetail } from './OrderDetail';

/** The POS's orders by the old client's filters, a page at a time, each with its actions. */
export const HistoryPage = () => {
  const [filter, setFilter] = useState(defaultFilter);
  const [detailId, setDetailId] = useState<string | null>(null);
  const page = filter.page ?? 1;
  const perPage = filter.perPage ?? 10;
  const { data, isLoading } = useQuery(orpc.orders.list.queryOptions({ input: filter }));

  return (
    <>
      <HeaderLayout>
        <Link className="inline-flex items-end text-sm font-semibold" to="/history">
          <HistoryIcon className="mr-1" />
          Захиалгын түүх
        </Link>
      </HeaderLayout>
      <div className="flex-auto overflow-hidden">
        <ScrollArea className="h-full max-h-full">
          <div className="px-3 pb-2 pt-3 text-sm font-semibold">Талбараар шүүх</div>
          <HistoryFilter loading={isLoading} perPage={perPage} onFilter={setFilter} />
          <HistoryTable
            orders={data?.orders ?? []}
            loading={isLoading}
            perPage={perPage}
            onDetail={setDetailId}
          />
          <HistoryPagination
            total={data?.total ?? 0}
            page={page}
            perPage={perPage}
            loading={isLoading}
            onPage={(next, size) => setFilter({ ...filter, page: next, perPage: size })}
          />
          <OrderDetail id={detailId} onClose={() => setDetailId(null)} />
        </ScrollArea>
      </div>
    </>
  );
};
