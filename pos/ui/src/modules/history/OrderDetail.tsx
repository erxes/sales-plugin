import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSetAtom } from 'jotai';
import {
  CalendarCheckIcon,
  CalendarPlusIcon,
  HashIcon,
  PrinterIcon,
  StoreIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { ITEM_STATUS_LABELS, ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { paidByType, paymentLabel } from '@/modules/payment/labels';
import { openOrderAtom } from '@/store/order.store';

const Row = ({ Icon, label, value }: { Icon: typeof HashIcon; label: string; value: string }) => (
  <div className="flex items-center justify-between py-1 text-sm">
    <span className="flex items-center text-black/60">
      <Icon className="mr-2 h-4 w-4" />
      {label}
    </span>
    <span className="font-semibold">{value}</span>
  </div>
);

const Actions = ({ order, onClose }: { order: Order; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const openOrder = useSetAtom(openOrderAtom);
  const [printing, setPrinting] = useState(false);
  const refresh = () => refreshOrders(queryClient);

  const cancel = useMutation(
    orpc.orders.cancel.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Захиалга цуцлагдлаа' });
        onClose();
        await refresh();
      },
      onError: ({ message }) => onError(message),
    }),
  );

  const back = useMutation(
    orpc.orders.return.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Захиалга буцаагдлаа' });
        await refresh();
      },
      onError: ({ message }) => onError(message),
    }),
  );

  if (!order.paidAt) {
    return (
      <div className="grid grid-cols-2 gap-2">
        <Button
          onClick={() => {
            openOrder(order);
            void navigate('/');
          }}
        >
          <StoreIcon className="mr-2 h-4 w-4" /> Кассанд нээх
        </Button>
        <Button
          variant="destructive"
          loading={cancel.isPending}
          onClick={() => cancel.mutate({ id: order.id })}
        >
          <XIcon className="mr-2 h-4 w-4" /> Цуцлах
        </Button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      <Button variant="outline" onClick={() => setPrinting(true)}>
        <PrinterIcon className="mr-2 h-4 w-4" /> Баримт хэвлэх
      </Button>
      {order.status !== 'return' && (
        <Button
          variant="destructive"
          loading={back.isPending}
          onClick={() =>
            back.mutate({
              id: order.id,
              cashAmount: order.cashAmount + order.mobileAmount,
              paidAmounts: order.paidAmounts,
            })
          }
        >
          <Undo2Icon className="mr-2 h-4 w-4" /> Буцаалт
        </Button>
      )}
      {printing && (
        <PrintReceipt orderId={order.id} kind="ebarimt" onDone={() => setPrinting(false)} />
      )}
    </div>
  );
};

/** An order's details beside the history: dates, lines, payments and what can be done with it. */
export const OrderDetail = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  const { config, currency } = useConfig();

  const { data: order } = useQuery({
    ...orpc.orders.detail.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex flex-col gap-3 overflow-y-auto sm:max-w-lg">
        <SheetTitle>Захиалга #{order?.number.split('_')[1]}</SheetTitle>
        {order && (
          <>
            <Card>
              <CardContent className="pt-4">
                <Row Icon={HashIcon} label="Дугаар" value={order.number} />
                <Row Icon={StoreIcon} label="Төрөл" value={ORDER_TYPE_LABELS[order.type]} />
                <Row Icon={CalendarPlusIcon} label="Үүсгэсэн" value={formatDate(order.createdAt)} />
                <Row Icon={CalendarCheckIcon} label="Төлсөн" value={formatDate(order.paidAt)} />
                <div className="flex justify-end pt-2">
                  <Badge>{ORDER_STATUS_LABELS[order.status]}</Badge>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Бараа</CardTitle>
              </CardHeader>
              <CardContent>
                {order.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between border-b py-2 text-sm last:border-0"
                  >
                    <div>
                      <p className="font-semibold">{item.name}</p>
                      <p className="text-xs text-black/60">
                        {item.quantity} x {formatMoney(item.unitPrice, currency)} ·{' '}
                        {ITEM_STATUS_LABELS[item.status]}
                      </p>
                    </div>
                    <span className="font-bold">
                      {formatMoney(Math.round(item.quantity * item.unitPrice), currency)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Төлбөр</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <div className="flex justify-between font-bold">
                  <span>Нийт</span>
                  <span>{formatMoney(order.totalAmount, currency)}</span>
                </div>
                {order.cashAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Бэлнээр</span>
                    <span>{formatMoney(order.cashAmount, currency)}</span>
                  </div>
                )}
                {paidByType(order.paidAmounts).map((paid) => (
                  <div className="flex justify-between" key={paid.type}>
                    <span>{paymentLabel(config, paid.type)}</span>
                    <span>{formatMoney(paid.amount, currency)}</span>
                  </div>
                ))}
                {order.syncError && (
                  <p className="pt-2 text-destructive">Илгээгдээгүй: {order.syncError}</p>
                )}
              </CardContent>
            </Card>
            <Actions order={order} onClose={onClose} />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};
