import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { OrderRow } from '@/lib/types';

const HEADS = [
  'Дугаар',
  'Cтатус',
  'Дүн',
  'Төрөл',
  'Үүсгэсэн огноо',
  'Төлбөр төлсөн огноо',
  'Хэрэглэгч',
];

/** The orders of a history page; a row opens its details. */
export const HistoryTable = ({
  orders,
  loading,
  onOpen,
}: {
  orders: OrderRow[];
  loading: boolean;
  onOpen: (id: string) => void;
}) => {
  const { config, currency } = useConfig();
  const users = new Map(config.users.map((user) => [user.id, user.fullName ?? user.email ?? '']));

  return (
    <div className="mx-4 rounded-md border mt-4">
      <Table>
        <TableHeader>
          <TableRow>
            {HEADS.map((head) => (
              <TableHead key={head}>{head}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((order) => (
            <TableRow key={order.id} className="cursor-pointer" onClick={() => onOpen(order.id)}>
              <TableCell>{order.number}</TableCell>
              <TableCell>
                <Badge>{ORDER_STATUS_LABELS[order.status]}</Badge>
              </TableCell>
              <TableCell>{formatMoney(order.totalAmount, currency)}</TableCell>
              <TableCell>{ORDER_TYPE_LABELS[order.type]}</TableCell>
              <TableCell>{formatDate(order.createdAt)}</TableCell>
              <TableCell>{formatDate(order.paidAt)}</TableCell>
              <TableCell>{(order.userId && users.get(order.userId)) || '-'}</TableCell>
            </TableRow>
          ))}
          {!loading && !orders.length && (
            <TableRow>
              <TableCell colSpan={HEADS.length} className="text-center text-black/60">
                Захиалга олдсонгүй
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
};
