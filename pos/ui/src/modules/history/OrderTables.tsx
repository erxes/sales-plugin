import { CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConfig } from '@/hooks/useConfig';
import { formatNum, toMajor } from '@/lib/money';
import type { Order, OrderItem } from '@/lib/types';
import { paidByType, paymentLabel } from '@/modules/payment/labels';

const useMoney = () => {
  const { currency } = useConfig();

  return (amount: number) => formatNum(toMajor(amount, currency));
};

/** The order's total and what paid it: cash, mobile and each other type it was paid by. */
export const OrderPayment = ({ order }: { order: Order }) => {
  const { config } = useConfig();
  const money = useMoney();

  const rows = [
    { key: 'total', label: 'Нийт дүн', amount: order.totalAmount },
    { key: 'cash', label: 'Бэлнээр', amount: order.cashAmount },
    { key: 'mobile', label: 'Цахимаар', amount: order.mobileAmount },
    ...paidByType(order.paidAmounts).map((paid) => ({
      key: paid.type,
      label: paymentLabel(config, paid.type),
      amount: paid.amount,
    })),
  ];

  return (
    <div>
      <CardTitle className="pb-1">Төлбөр</CardTitle>
      <div className="rounded-lg border">
        <Table>
          <TableHeader className="border-b">
            <TableRow>
              <TableHead className="h-8">Төрөл</TableHead>
              <TableHead className="h-8">Дүн</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow className="border-b" key={row.key}>
                <TableCell className="h-8">{row.label}</TableCell>
                <TableCell className="h-8">{money(row.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

const HEADS = [
  'Бүтээгдэхүүний нэр',
  'Нэгж үнэ',
  'Тоо ширхэг',
  'Дүн',
  'Хямдрал',
  'Төлөв',
  'Сав баглаа эсэх',
  'Aвч явах',
];

const yes = (value: boolean) => (value ? 'Тийм' : '-');

/** The order's lines: price, count, amount, discount, kitchen status, and how they go. */
export const OrderItems = ({ items }: { items: OrderItem[] }) => {
  const money = useMoney();

  return (
    <div>
      <CardTitle className="pb-1">Барааны нэр төрөл</CardTitle>
      <div className="col-span-3 rounded-lg border">
        <Table>
          <TableHeader className="whitespace-nowrap border-b">
            <TableRow>
              {HEADS.map((head) => (
                <TableHead key={head} className="h-8">
                  {head}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow className="border-b" key={item.id}>
                <TableCell className="h-8 whitespace-nowrap">{item.name}</TableCell>
                <TableCell className="h-8">{money(item.unitPrice)}</TableCell>
                <TableCell className="h-8">{item.quantity}</TableCell>
                <TableCell className="h-8">
                  {money(Math.round(item.unitPrice * item.quantity))}
                </TableCell>
                <TableCell className="h-8">{money(item.discount)}</TableCell>
                <TableCell className="h-8">{item.status}</TableCell>
                <TableCell className="h-8">{yes(item.isPackage)}</TableCell>
                <TableCell className="h-8">{yes(item.isTake)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
