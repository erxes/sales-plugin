import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconChefHat, IconCircleCheck, IconHourglass } from '@tabler/icons-react';
import { Badge, cn, type RecordTableColumnDef, Spinner } from 'erxes-ui';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useConfig } from '@/hooks/useConfig';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';
import { TillPageHeader } from '@/modules/header/TillPageHeader';
import { ListEmpty, PagedTable, type Paging } from '@/modules/records/PagedTable';
import { preparingColumns, readyColumns } from './waitingColumns';

const useCompleteReady = (orders: OrderRow[], waitMs: number) => {
  const queryClient = useQueryClient();
  const asked = useRef(new Set<string>());

  const complete = useMutation(
    orpc.orders.changeStatus.mutationOptions({
      onSuccess: () => refreshOrders(queryClient),
      onError: (_error, { id }) => {
        asked.current.delete(id);
      },
    }),
  );

  const tick = useEffectEvent(() => {
    const now = Date.now();

    for (const order of orders) {
      if (
        order.status === 'done' &&
        order.updatedAt.getTime() + waitMs <= now &&
        !asked.current.has(order.id)
      ) {
        asked.current.add(order.id);
        complete.mutate({ id: order.id, status: 'complete' });
      }
    }
  });

  useEffect(() => {
    const timer = setInterval(tick, 1000);

    return () => clearInterval(timer);
  }, []);
};

const ALL_LOADED: Paging = {
  isLoading: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: () => undefined,
};

const Column = ({
  title,
  description,
  orders,
  columns,
  tableId,
  ready,
}: {
  title: string;
  description: string;
  orders: OrderRow[];
  columns: RecordTableColumnDef<OrderRow>[];
  tableId: string;
  ready?: boolean;
}) => {
  const Icon = ready ? IconCircleCheck : IconChefHat;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 px-4 pt-3">
        <span
          className={cn(
            'flex size-8 flex-none items-center justify-center rounded-md',
            ready ? 'bg-success/10 text-success-text' : 'bg-muted text-muted-foreground',
          )}
          aria-hidden
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="truncate text-xs text-muted-foreground">{description}</p>
        </div>
        <Badge variant={ready ? 'success' : 'secondary'}>{orders.length}</Badge>
      </header>
      <div className="relative min-h-0 flex-1">
        <PagedTable
          tableId={tableId}
          columns={columns}
          rows={orders}
          paging={ALL_LOADED}
          stickyColumns={['number']}
          empty={<ListEmpty icon={Icon} title="Одоогоор захиалга алга" description={description} />}
        />
      </div>
    </section>
  );
};

export const WaitingPage = () => {
  useLiveOrders();

  const { config } = useConfig();

  const { data, isLoading } = useQuery(
    orpc.orders.list.queryOptions({
      input: {
        statuses: ['done', 'doing', 'reDoing'],
        sortField: 'updatedAt',
        sortDirection: 'desc',
        perPage: 60,
      },
    }),
  );

  const orders = data?.orders ?? [];

  useCompleteReady(orders, (config.pos.waitingScreen.value ?? 3) * 60_000);

  return (
    <>
      <TillPageHeader items={[{ label: 'Хүлээлгэ', icon: IconHourglass, to: '/waiting' }]} />
      {isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col divide-y lg:flex-row lg:divide-x lg:divide-y-0">
          <Column
            title="Бэлтгэж байна"
            description="Гал тогоонд хийгдэж байгаа захиалга"
            orders={orders.filter((order) => order.status !== 'done')}
            columns={preparingColumns}
            tableId="pos_waiting_preparing"
          />
          <Column
            title="Бэлэн боллоо"
            description="Дугаараа хараад захиалгаа аваарай"
            orders={orders.filter((order) => order.status === 'done')}
            columns={readyColumns}
            tableId="pos_waiting_ready"
            ready
          />
        </div>
      )}
    </>
  );
};
