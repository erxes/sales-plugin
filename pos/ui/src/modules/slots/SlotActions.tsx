import { IconCalendarEvent, IconCheck, IconLink, IconPlus, IconUnlink } from '@tabler/icons-react';
import { format } from 'date-fns';
import { Badge, DropdownMenu, cn } from 'erxes-ui';
import { useAtomValue, useSetAtom } from 'jotai';
import type { ReactNode } from 'react';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import type { OrderRow, Slot } from '@/lib/types';
import { useOpenOrder } from '@/modules/orders/ActiveOrders';
import { activeOrderIdAtom, cartChangedAtom } from '@/store/cart.store';
import { slotCodeAtom } from '@/store/order.store';
import { selectedTabAtom } from '@/store/ui.store';
import { type SlotStatus, slotStatusOf } from './slotStatuses';
import { shortNumber } from '@/lib/utils';

export const useSlotActions = () => {
  const activeId = useAtomValue(activeOrderIdAtom);
  const slotCode = useAtomValue(slotCodeAtom);
  const setSlotCode = useSetAtom(slotCodeAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const setTab = useSetAtom(selectedTabAtom);
  const { choose, dialog } = useOpenOrder();
  const toProducts = () => setTab('products');

  const seat = (code: string) => {
    setSlotCode(code);
    setChanged(true);
    toProducts();
  };

  const unseat = () => {
    setSlotCode(null);
    setChanged(true);
  };

  return {
    activeId,
    slotCode,
    dialog,
    seat,
    unseat,
    toggle: (code: string) => (slotCode === code ? unseat() : seat(code)),
    open: (id: string) => (id === activeId ? toProducts() : choose(id, toProducts)),
    start: (code: string) => (activeId ? choose(null, () => seat(code)) : seat(code)),
  };
};

export type SlotActionsApi = ReturnType<typeof useSlotActions>;

const OrderItem = ({ order, actions }: { order: OrderRow; actions: SlotActionsApi }) => {
  const { currency } = useConfig();

  return (
    <DropdownMenu.Item className="tabular-nums" onClick={() => actions.open(order.id)}>
      {order.isPre && <IconCalendarEvent />}
      <span className="font-medium">{shortNumber(order.number)}</span>
      <span className="truncate text-muted-foreground">
        {order.isPre && order.dueAt
          ? format(order.dueAt, 'yyyy/MM/dd HH:mm')
          : ORDER_STATUS_LABELS[order.status]}
      </span>
      <span className="ml-auto font-medium">{formatMoney(order.totalAmount, currency)}</span>
      {order.id === actions.activeId && <IconCheck />}
    </DropdownMenu.Item>
  );
};

const OrderItems = ({ orders, actions }: { orders: OrderRow[]; actions: SlotActionsApi }) => {
  const now = orders.filter((order) => !order.isPre);
  const pre = orders.filter((order) => order.isPre);

  return (
    <>
      {now.length > 0 && <DropdownMenu.Separator />}
      {now.map((order) => (
        <OrderItem key={order.id} order={order} actions={actions} />
      ))}
      {pre.length > 0 && (
        <>
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Урьдчилсан захиалгууд</DropdownMenu.Label>
        </>
      )}
      {pre.map((order) => (
        <OrderItem key={order.id} order={order} actions={actions} />
      ))}
    </>
  );
};

export const SlotActions = ({
  table,
  orders,
  status,
  actions,
  children,
}: {
  table: Slot;
  orders: OrderRow[];
  status: SlotStatus;
  actions: SlotActionsApi;
  children: ReactNode;
}) => {
  const { label, dotClassName, badge } = slotStatusOf(status);
  const isSet = actions.slotCode === table.code;

  return (
    <DropdownMenu>
      {children}
      <DropdownMenu.Content align="start" className="w-64">
        <div className="flex items-center gap-2 px-2 pb-2 pt-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{table.name || table.code}</p>
            <p className="font-mono text-xs text-muted-foreground">{table.code}</p>
          </div>
          <Badge variant={badge} className="flex-none">
            <span className={cn('size-1.5 rounded-full', dotClassName)} aria-hidden />
            {label}
          </Badge>
        </div>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onClick={() => (isSet ? actions.unseat() : actions.seat(table.code))}>
          {isSet ? <IconUnlink /> : <IconLink />}
          {isSet ? 'Захиалгаас чөлөөлөх' : 'Захиалгад оноох'}
        </DropdownMenu.Item>
        <DropdownMenu.Item onClick={() => actions.start(table.code)}>
          <IconPlus />
          Захиалга үүсгэх
        </DropdownMenu.Item>
        <OrderItems orders={orders} actions={actions} />
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
