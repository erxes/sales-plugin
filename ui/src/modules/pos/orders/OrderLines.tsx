import { PanelSection, useFormat, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { PosOrderDetail } from '~/lib/types.ts';

/** What the order sold, as the till priced it: each product, how many at what price, its amount. */
export const OrderLines = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const inCurrency = useMoney();
  const format = useFormat();
  const money = (amount: number) => inCurrency(amount, order.currency);

  return (
    <PanelSection title={t('products', 'Products')}>
      <ul className="flex flex-col divide-y">
        {order.lines.map((line) => (
          <li key={line.id} className="flex items-start justify-between gap-4 py-2">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium wrap-anywhere">{line.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {[
                  `${format.number(line.quantity)} × ${money(line.unitPrice)}`,
                  line.discount
                    ? t('line-discount-off', '{{amount}} off', { amount: money(line.discount) })
                    : null,
                  line.isTake ? t('to-take', 'to take') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <span className="flex-none tabular-nums">{money(line.amount)}</span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
};
