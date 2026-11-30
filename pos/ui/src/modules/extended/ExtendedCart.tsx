import { Table } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { cartAtom } from '@/store/cart.store';

const formatIndex = (index: number) => String(index + 1).padStart(2, '0');

export const ExtendedCart = () => {
  const cart = useAtomValue(cartAtom);
  const { currency } = useConfig();

  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.Head className="w-10 md:w-12">#</Table.Head>
          <Table.Head>Барааны нэр</Table.Head>
          <Table.Head className="w-14 text-right md:w-28">Тоо ширхэг</Table.Head>
          <Table.Head className="hidden w-36 text-right md:table-cell">Үнэ</Table.Head>
          <Table.Head className="w-24 text-right md:w-36">Нийт үнэ</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {cart.map((item, index) => (
          <Table.Row key={item.key}>
            <Table.Cell>
              <span className="block px-2 text-muted-foreground tabular-nums">
                {formatIndex(index)}
              </span>
            </Table.Cell>
            <Table.Cell>
              <span className="block truncate px-2 font-medium">{item.name}</span>
            </Table.Cell>
            <Table.Cell className="text-right">
              <span className="block px-2 tabular-nums">{item.quantity}</span>
            </Table.Cell>
            <Table.Cell className="hidden text-right md:table-cell">
              <span className="block px-2 tabular-nums">
                {formatMoney(item.unitPrice, currency)}
              </span>
            </Table.Cell>
            <Table.Cell className="text-right">
              <span className="block px-2 font-medium tabular-nums">
                {formatMoney(Math.round(item.unitPrice * item.quantity), currency)}
              </span>
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
};
