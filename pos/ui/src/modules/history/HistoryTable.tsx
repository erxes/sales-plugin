import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_TYPE_LABELS } from '@/lib/constants';
import { formatNum, toMajor } from '@/lib/money';
import type { OrderRow } from '@/lib/types';
import { HistoryItemAction } from './HistoryItemAction';

const HEADS = [
  'Дугаар',
  'Cтатус',
  'Дүн',
  'Төрөл',
  'Үүсгэсэн огноо',
  'Өөрчилсөн огноо',
  'Төлбөр төлсөн огноо',
  'Хэрэглэгч',
  '',
];

const when = (date: Date | null) => (date ? format(date, 'yyyy.MM.dd HH:mm') : '-');

/** As many grey rows as a page holds, while it loads. */
const LoadingList = ({ rows }: { rows: number }) =>
  Array.from({ length: rows }, (_, row) => (
    <TableRow key={row} style={{ height: 49 }}>
      {HEADS.map((head) => (
        <TableCell key={head}>
          <Skeleton className="h-4 w-full" />
        </TableCell>
      ))}
    </TableRow>
  ));

/** The orders of a history page, as the old client's columns; each row has its actions. */
export const HistoryTable = ({
  orders,
  loading,
  perPage,
  onDetail,
}: {
  orders: OrderRow[];
  loading: boolean;
  perPage: number;
  onDetail: (id: string) => void;
}) => {
  const { config, currency } = useConfig();
  const emails = new Map(config.users.map((user) => [user.id, user.email ?? '']));

  return (
    <div className="mx-4 mt-4 rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {HEADS.map((head) => (
              <TableHead key={head}>{head}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <LoadingList rows={perPage} />
          ) : (
            orders.map((order) => (
              <TableRow key={order.id}>
                <TableCell>{order.number}</TableCell>
                <TableCell>
                  <Badge>{order.status}</Badge>
                </TableCell>
                <TableCell>{formatNum(toMajor(order.totalAmount, currency))}</TableCell>
                <TableCell>{ORDER_TYPE_LABELS[order.type]}</TableCell>
                <TableCell>{when(order.createdAt)}</TableCell>
                <TableCell>{when(order.updatedAt)}</TableCell>
                <TableCell>{when(order.paidAt)}</TableCell>
                <TableCell>{(order.userId && emails.get(order.userId)) || '-'}</TableCell>
                <TableCell>
                  <HistoryItemAction order={order} onDetail={() => onDetail(order.id)} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
};
