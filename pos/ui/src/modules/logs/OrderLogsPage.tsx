import { useInfiniteQuery } from '@tanstack/react-query';
import { HistoryIcon, LockIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { useQueryState } from '@/hooks/useQueryState';
import { orpc } from '@/lib/orpc';
import { HeaderLayout, HeaderTitle } from '@/modules/header/HeaderLayout';
import { OrderDetail } from '@/modules/history/OrderDetail';
import { OrderLogPanel } from './OrderLogPanel';
import { OrderLogsFilter } from './OrderLogsFilter';
import { OrderLogsTable } from './OrderLogsTable';
import type { OrderLog } from './orderLogUtils';
import { useOrderLogsVariables } from './useOrderLogsVariables';
import { useUserLabel } from './useUserLabel';

const PER_PAGE = 50;

/** The filtered logs, newest first, a page at a time; new ones show within 10 seconds. */
const useOrderLogs = () => {
  const variables = useOrderLogsVariables();

  const query = useInfiniteQuery(
    orpc.logs.list.infiniteOptions({
      input: (page: number) => ({ ...variables, page, perPage: PER_PAGE }),
      initialPageParam: 1,
      getNextPageParam: (last, pages) =>
        pages.length * PER_PAGE < last.total ? pages.length + 1 : undefined,
      refetchInterval: 10_000,
    }),
  );

  // A log written while paging shifts the pages by one, so a row can come twice.
  const seen = new Set<string>();

  const logs: OrderLog[] = (query.data?.pages ?? [])
    .flatMap((page) => page.logs)
    .filter((log) => {
      if (seen.has(log.id)) return false;

      seen.add(log.id);

      return true;
    });

  return { ...query, logs, total: query.data?.pages[0]?.total ?? 0 };
};

const OrderLogsList = () => {
  const [logId, setLogId] = useQueryState('log', z.string());
  const [orderId, setOrderId] = useState<string | null>(null);
  const userLabel = useUserLabel();

  const [refreshing, setRefreshing] = useState(false);

  const { logs, total, isLoading, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } =
    useOrderLogs();

  const openLog = logs.find((log) => log.id === logId);

  const refresh = async () => {
    setRefreshing(true);

    try {
      const result = await refetch();

      if (result.error) return onError(result.error.message);

      toast({
        variant: 'success',
        title: 'Лог шинэчлэгдлээ',
        description: `${result.data?.pages[0]?.total ?? 0} лог`,
      });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-auto overflow-hidden bg-background">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-10 flex-none items-center gap-3 border-b bg-background px-4 py-1 md:pl-6 md:pr-4">
          <OrderLogsFilter>
            <div className="h-7 whitespace-nowrap text-[13px] font-medium leading-7 text-muted-foreground">
              {isLoading ? <Skeleton className="mt-1.5 inline-block h-4 w-20" /> : `${total} лог`}
            </div>
          </OrderLogsFilter>
          <Button
            type="button"
            variant="outline"
            disabled={refreshing}
            onClick={() => void refresh()}
            className="ml-auto h-7 flex-none gap-1.5 rounded px-2.5 text-[13px] font-medium"
          >
            <RefreshCwIcon
              className={refreshing ? 'size-4 animate-spin' : 'size-4'}
              aria-hidden="true"
            />
            Шинэчлэх
          </Button>
        </div>
        <div className="min-h-0 flex-auto pb-3 pl-1 pt-3 md:pl-3 md:pr-1">
          <OrderLogsTable
            logs={logs}
            loading={isLoading}
            error={error?.message}
            hasNextPage={hasNextPage}
            onLoadMore={() => {
              if (!isFetchingNextPage) void fetchNextPage();
            }}
            onOpen={setLogId}
            onOpenOrder={setOrderId}
            userLabel={userLabel}
          />
        </div>
      </div>
      {openLog && <OrderLogPanel key={openLog.id} log={openLog} onClose={() => setLogId(null)} />}
      <OrderDetail id={orderId} onClose={() => setOrderId(null)} />
    </div>
  );
};

/** Who changed which order, cart or cash-up, and how: erxes 3.0's change log list, for admins. */
export const OrderLogsPage = () => {
  const { isAdmin } = useConfig();

  return (
    <>
      <HeaderLayout>
        <HeaderTitle href="/order-logs" Icon={HistoryIcon}>
          Өөрчлөлтийн лог
        </HeaderTitle>
      </HeaderLayout>
      {isAdmin ? (
        <OrderLogsList />
      ) : (
        <div className="flex flex-auto flex-col items-center justify-center px-6 py-20 text-center">
          <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <LockIcon className="size-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-medium">Хандах эрхгүй</h2>
          <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
            Өөрчлөлтийн логийг зөвхөн админ эрхтэй хэрэглэгч харна.
          </p>
        </div>
      )}
    </>
  );
};
