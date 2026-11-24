import { MoreHorizontalIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useConfig } from '@/hooks/useConfig';
import type { OrderRow } from '@/lib/types';
import { useOpenOrder } from '@/modules/orders/ActiveOrders';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { OrderCancel } from './OrderCancel';
import { OrderReturn } from './OrderReturn';

/**
 * An order's actions: open it in the till while unpaid, print its receipt once paid, show its
 * detail, return it once paid (an admin's to do), or delete it while unpaid.
 */
export const HistoryItemAction = ({
  order,
  onDetail,
}: {
  order: OrderRow;
  onDetail: () => void;
}) => {
  const navigate = useNavigate();
  const { choose, dialog } = useOpenOrder(() => void navigate('/'));
  const [printing, setPrinting] = useState(false);
  const [returning, setReturning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const { isAdmin } = useConfig();
  const paid = Boolean(order.paidAt);

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8 p-0">
            <span className="sr-only">Open menu</span>
            <MoreHorizontalIcon className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Үйлдэлүүд</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => choose(order.id)} disabled={paid}>
            Идэвхтэй захиалга
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPrinting(true)} disabled={!paid}>
            Баримт хэвлэх
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onDetail}>Дэлгэрэнгүй</DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setReturning(true)}
            disabled={!isAdmin || !paid || order.status === 'return'}
          >
            Буцааx
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onClick={() => setCancelling(true)}
            disabled={paid}
          >
            Устгах
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
      {printing && (
        <PrintReceipt orderId={order.id} kind="ebarimt" onDone={() => setPrinting(false)} />
      )}
      <OrderReturn order={order} open={returning} onOpenChange={setReturning} />
      <OrderCancel order={order} open={cancelling} onOpenChange={setCancelling} />
    </>
  );
};
