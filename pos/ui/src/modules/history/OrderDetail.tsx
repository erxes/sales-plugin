import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  AlarmClockIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckCircle,
  CircleIcon,
  GaugeCircle,
  HashIcon,
  LampIcon,
  type LucideIcon,
  Luggage,
  StopCircle,
  StoreIcon,
  TruckIcon,
  Undo2Icon,
  User,
  UserCog,
  XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import type { Order, OrderStatus } from '@/lib/types';
import { OrderItems, OrderPayment } from './OrderTables';
import { OrderChangeLogs } from './OrderChangeLogs';
import { OrderReceipts } from './OrderReceipts';

const STATUS_ICONS: Record<OrderStatus, LucideIcon> = {
  new: CircleIcon,
  doing: StopCircle,
  reDoing: StopCircle,
  pending: GaugeCircle,
  done: CircleIcon,
  complete: CheckCircle,
  return: Undo2Icon,
};

const TYPE_ICONS: Partial<Record<Order['type'], LucideIcon>> = {
  eat: StoreIcon,
  take: Luggage,
  delivery: TruckIcon,
};

const when = (date: Date | null) => (date ? format(date, 'yyyy.MM.dd HH:mm') : '');

const DescriptionCard = ({
  title,
  value,
  Icon,
}: {
  title: string;
  value: string;
  Icon?: LucideIcon;
}) => (
  <Card>
    <CardHeader className="p-2 pb-1">
      <CardTitle className="text-xs font-medium text-slate-500">{title}</CardTitle>
    </CardHeader>
    <CardContent className="flex items-center px-2 pb-2">
      {Icon && <Icon className="mr-1 h-5 w-5 text-slate-800" strokeWidth={1.9} />}
      <div className="text-sm font-semibold text-slate-800">{value}</div>
    </CardContent>
  </Card>
);

/** What the order is: its number, status, type, dates, table, cashier, buyer and note. */
const Descriptions = ({ order }: { order: Order }) => {
  const { config } = useConfig();
  const cashier = config.users.find((user) => user.id === order.userId);

  return (
    <div className="grid gap-2 md:grid-cols-3">
      <DescriptionCard title="Захиалгын дугаар" value={order.number} Icon={HashIcon} />
      <DescriptionCard title="Төлөв" value={order.status} Icon={STATUS_ICONS[order.status]} />
      <DescriptionCard title="Төрөл" value={order.type} Icon={TYPE_ICONS[order.type]} />
      <DescriptionCard
        title="Үүсгэсэн огноо"
        value={when(order.createdAt)}
        Icon={CalendarPlusIcon}
      />
      <DescriptionCard
        title="Төлбөр төлсөн огноо"
        value={when(order.paidAt)}
        Icon={CalendarCheckIcon}
      />
      <DescriptionCard title="Өөрчилсөн огноо" value={when(order.updatedAt)} Icon={CalendarIcon} />
      {order.dueAt && (
        <DescriptionCard
          title="Дуусах огноо /DueDate/"
          value={when(order.dueAt)}
          Icon={CalendarClockIcon}
        />
      )}
      {order.isPre && (
        <DescriptionCard title="Урьдчилсан захиалга эсэх" value="Тийм" Icon={AlarmClockIcon} />
      )}
      {order.slotCode && <DescriptionCard title="Байрлал" value={order.slotCode} Icon={LampIcon} />}
      <DescriptionCard title="Кассчин" value={cashier?.email ?? ''} Icon={UserCog} />
      {order.buyerName && <DescriptionCard title="Харилцагч" value={order.buyerName} Icon={User} />}
      {order.description && (
        <Card className="col-span-3">
          <CardHeader className="p-2 pb-1">
            <CardTitle className="text-xs font-medium text-slate-500">Тайлбар</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center px-2 pb-2">
            <div className="text-sm text-slate-800">{order.description}</div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

/** The order's detail in a side sheet, as the old history showed it. */
export const OrderDetail = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  const { data: order } = useQuery({
    ...orpc.orders.detail.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  if (!id || !order) return null;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-3xl">
        <div className="flex items-start justify-between pb-3 text-sm font-bold">
          <SheetTitle className="text-sm font-bold">Захиалгын дэлгэрэнгүй</SheetTitle>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" className="-mt-2.5">
              <XIcon className="h-5 w-5" />
            </Button>
          </SheetClose>
        </div>
        <div className="space-y-3">
          <Descriptions order={order} />
          <OrderPayment order={order} />
          <OrderItems items={order.items} />
          <OrderReceipts orderId={order.id} />
          <OrderChangeLogs orderId={order.id} />
        </div>
      </SheetContent>
    </Sheet>
  );
};
