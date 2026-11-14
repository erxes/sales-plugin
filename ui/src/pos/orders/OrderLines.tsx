import { Table } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '../../lib/format.ts';
import type { PosOrderDetail } from '../../lib/types.ts';

/** What the order sold, as the till priced it. */
export const OrderLines = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const money = (amount: number) => formatMoney(amount, order.currency);

  return (
    <section className="flex flex-col gap-2" aria-labelledby="order-lines">
      <h3 id="order-lines" className="text-sm font-semibold">
        {t('products', 'Products')}
      </h3>
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head>{t('product', 'Product')}</Table.Head>
            <Table.Head className="text-right">{t('quantity', 'Qty')}</Table.Head>
            <Table.Head className="text-right">{t('unit-price', 'Price')}</Table.Head>
            <Table.Head className="text-right">{t('discount', 'Discount')}</Table.Head>
            <Table.Head className="text-right">{t('amount', 'Amount')}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {order.lines.map((line) => (
            <Table.Row key={line.id}>
              <Table.Cell className="max-w-56 truncate">
                {line.name}
                {line.isTake && (
                  <span className="ml-1.5 text-xs text-muted-foreground">
                    {t('to-take', 'to take')}
                  </span>
                )}
              </Table.Cell>
              <Table.Cell className="text-right tabular-nums">{line.quantity}</Table.Cell>
              <Table.Cell className="text-right tabular-nums">{money(line.unitPrice)}</Table.Cell>
              <Table.Cell className="text-right tabular-nums">
                {line.discount ? money(line.discount) : ''}
              </Table.Cell>
              <Table.Cell className="text-right tabular-nums">{money(line.amount)}</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
      <span className="text-right text-sm font-semibold tabular-nums">
        {t('total', 'Total')} {money(order.totalAmount)}
      </span>
    </section>
  );
};
