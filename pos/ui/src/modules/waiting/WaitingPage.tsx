import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HourglassIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useRef } from 'react';
import { Link } from 'react-router';
import { Loader } from '@/components/ui/loader';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useConfig } from '@/hooks/useConfig';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';
import { HeaderLayout } from '@/modules/header/HeaderLayout';

/**
 * Completes each ready order once it has shown `waitMs`, as the old screen did, so it leaves the
 * screen; each order is asked once.
 */
const useCompleteReady = (orders: OrderRow[], waitMs: number) => {
  const queryClient = useQueryClient();
  const asked = useRef(new Set<string>());

  const complete = useMutation(
    orpc.orders.changeStatus.mutationOptions({ onSuccess: () => refreshOrders(queryClient) }),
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

/** The pick-up screen: the numbers of the orders being made and ready, live, as big as can be. */
export const WaitingPage = () => {
  useLiveOrders();

  const { config } = useConfig();

  const { data, isLoading } = useQuery(
    orpc.orders.list.queryOptions({
      input: {
        statuses: ['done', 'doing', 'reDoing'],
        sortField: 'updatedAt',
        sortDirection: 'desc',
        perPage: 30,
      },
    }),
  );

  useCompleteReady(data?.orders ?? [], (config.pos.waitingScreen.value ?? 3) * 60_000);

  return (
    <>
      <HeaderLayout>
        <Link className="inline-flex items-end text-sm font-semibold" to="/waiting">
          <HourglassIcon className="mr-1" />
          Хүлээлгийн дэлгэц
        </Link>
      </HeaderLayout>
      {isLoading ? (
        <Loader />
      ) : (
        <ScrollArea>
          <div className="m-5 grid grid-cols-5 flex-wrap gap-8 xl:grid-cols-6 2xl:grid-cols-8">
            {(data?.orders ?? []).map((order) => (
              <div key={order.id} className="text-center text-6xl font-black 2xl:text-7xl">
                {order.number.split('_')[1]}
              </div>
            ))}
          </div>
        </ScrollArea>
      )}
    </>
  );
};
