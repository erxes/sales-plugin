import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, ChevronsUpDownIcon, PackagePlus, SoupIcon, TruckIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Toggle } from '@/components/ui/toggle';
import { onError } from '@/components/ui/use-toast';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { ACTIVE_STATUSES, ORDER_STATUS_LABELS } from '@/lib/constants';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order, OrderItem } from '@/lib/types';
import { cn } from '@/lib/utils';
import { HeaderLayout } from '@/modules/header/HeaderLayout';

const COLUMNS = 3;

/** How long ago, as `12:05`, ticking each second. */
const TimerBadge = ({ since }: { since: Date }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1_000);

    return () => clearInterval(tick);
  }, []);

  const seconds = Math.max(0, Math.floor((now - since.getTime()) / 1_000));
  const late = seconds > 15 * 60;

  return (
    <Badge variant={late ? 'destructive' : 'secondary'} className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </Badge>
  );
};

const useRefresh = () => {
  const queryClient = useQueryClient();

  return () => refreshOrders(queryClient);
};

const ActiveOrderItem = ({ item }: { item: OrderItem }) => {
  const refresh = useRefresh();

  const change = useMutation(
    orpc.orders.changeItemStatus.mutationOptions({
      onSuccess: refresh,
      onError: ({ message }) => onError(message),
    }),
  );

  const Icon = item.isTake ? TruckIcon : SoupIcon;
  const isDone = item.status === 'done';

  return (
    <div className="hover:bg-slate-100 rounded-sm">
      <Toggle
        disabled={change.isPending}
        pressed={isDone}
        className="flex-col w-full items-start h-auto py-2"
        onPressedChange={() => change.mutate({ id: item.id, status: isDone ? 'confirm' : 'done' })}
      >
        <div className="w-full justify-between flex">
          <span className={cn('inline-flex items-end text-xs', isDone && 'line-through')}>
            <Icon className="h-5 w-5 mr-1" />
            {item.name}
          </span>
          <b>x{item.quantity}</b>
        </div>
      </Toggle>
      {item.description && <p className="px-3 pb-2 text-left text-xs">{item.description}</p>}
    </div>
  );
};

const ActiveOrder = ({ order }: { order: Order }) => {
  const refresh = useRefresh();
  const [show, setShow] = useState(true);
  const [day, count] = order.number.split('_');
  const TypeIcon = order.type === 'eat' ? SoupIcon : TruckIcon;

  const change = useMutation(
    orpc.orders.changeStatus.mutationOptions({
      onSuccess: refresh,
      onError: ({ message }) => onError(message),
    }),
  );

  const next = order.status === 'new' || order.status === 'pending' ? 'doing' : 'done';

  return (
    <Collapsible open={show} onOpenChange={setShow}>
      <Card>
        <CardHeader className="pb-2 flex-row space-y-0 gap-1 items-start">
          <CardTitle className="flex items-center justify-between flex-wrap flex-auto flex-row gap-1">
            <div className="inline-flex items-center">
              <TypeIcon className="mr-1 h-5 w-5" />
              <span>
                <span className="text-base">{count}</span>{' '}
                <small className="text-slate-600 font-normal">{day}</small>
                {order.slotCode && <small className="pl-1">({order.slotCode})</small>}
              </span>
            </div>
            <div className="inline-flex items-center space-x-1">
              <TimerBadge since={order.dueAt ?? order.updatedAt} />
              <Badge>{ORDER_STATUS_LABELS[order.status]}</Badge>
            </div>
          </CardTitle>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-mr-1 px-2 h-8" aria-label="Дэлгэх">
              <ChevronsUpDownIcon className="h-4 w-4" />
            </Button>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="pb-2">
            <div className="border-y border-dashed py-1 space-y-0.5">
              {order.items
                .filter((item) => !item.isPackage)
                .map((item) => (
                  <ActiveOrderItem key={item.id} item={item} />
                ))}
            </div>
          </CardContent>
        </CollapsibleContent>
        <CardFooter className="justify-between gap-2">
          <p className="text-xs text-black/60">{order.description}</p>
          <Button
            size="sm"
            className={next === 'done' ? 'bg-green-500 hover:bg-green-500/90' : undefined}
            loading={change.isPending}
            onClick={() => change.mutate({ id: order.id, status: next })}
          >
            {next === 'done' && <CheckIcon className="mr-1 h-4 w-4" />}
            {next === 'done' ? 'Бэлэн' : 'Хийж эхлэх'}
          </Button>
        </CardFooter>
      </Card>
    </Collapsible>
  );
};

/** The kitchen screen: orders still to make, oldest first, live from every till. */
export const ProgressPage = () => {
  useLiveOrders();

  const { data } = useQuery(
    orpc.orders.withItems.queryOptions({
      input: { statuses: ACTIVE_STATUSES.filter((one) => one !== 'pending'), perPage: 100 },
    }),
  );

  const orders = (data ?? []).toReversed();

  const columns = Array.from({ length: COLUMNS }, (_, at) =>
    orders.filter((_order, index) => index % COLUMNS === at),
  );

  return (
    <>
      <HeaderLayout>
        <span className="inline-flex items-end text-sm font-semibold">
          <PackagePlus className="mr-1" />
          Бэлтгэл
        </span>
      </HeaderLayout>
      <div className="flex-auto overflow-y-auto">
        {!orders.length && <p className="p-8 text-center text-black/60">Бэлтгэх захиалга алга</p>}
        <div
          className="mx-4 grid gap-3 my-3"
          style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
        >
          {columns.map((column, index) => (
            <div className="space-y-3" key={index}>
              {column.map((order) => (
                <ActiveOrder order={order} key={order.id} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
};
