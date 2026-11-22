import { useQuery } from '@tanstack/react-query';
import { HistoryIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { endOfDay, startOfDay } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { type Filter, HistoryFilters, PAID } from './HistoryFilters';
import { HistoryTable } from './HistoryTable';
import { OrderDetail } from './OrderDetail';

const PER_PAGE = 20;

/** The POS's orders, newest first, with filters and pages. */
export const HistoryPage = () => {
  const [filter, setFilter] = useState<Filter>({ search: '', paid: 'all', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);

  const { data, isLoading } = useQuery(
    orpc.orders.list.queryOptions({
      input: {
        search: filter.search || undefined,
        paid: PAID[filter.paid],
        from: filter.from ? startOfDay(filter.from) : undefined,
        to: filter.to ? endOfDay(filter.to) : undefined,
        page,
        perPage: PER_PAGE,
      },
    }),
  );

  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PER_PAGE));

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
          <div className="pb-2 pt-3 px-3 text-sm font-semibold">Талбараар шүүх</div>
          <HistoryFilters
            filter={filter}
            onChange={(next) => {
              setFilter(next);
              setPage(1);
            }}
          />
          <HistoryTable orders={data?.orders ?? []} loading={isLoading} onOpen={setDetailId} />
          <div className="mx-4 my-3 flex items-center justify-end gap-2 text-sm">
            <span>
              {page} / {pages} · Нийт {data?.total ?? 0}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Өмнөх
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Дараах
            </Button>
          </div>
        </ScrollArea>
      </div>
      <OrderDetail id={detailId} onClose={() => setDetailId(null)} />
    </>
  );
};
