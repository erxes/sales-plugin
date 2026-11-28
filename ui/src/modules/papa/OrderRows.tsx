import { PanelSection, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { PosOrderDetail } from '~/lib/types.ts';

/** The order the delivery carries: its number, whether it is paid, and the goods. */
export const OrderRows = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const dates = useDates();

  return (
    <PanelSection title={t('papa-order', 'Order')}>
      <Row icon={FIELD_ICONS.number} label={t('number', 'Number')}>
        {order.number}
      </Row>
      <Row icon={FIELD_ICONS.paid} label={t('papa-order-paid', 'Payment')}>
        {order.paidAt
          ? t('papa-paid-at', 'Paid {{when}}', { when: dates.dateTime(order.paidAt) })
          : t('papa-not-paid', 'Not paid')}
      </Row>
      <Row icon={FIELD_ICONS.amount} label={t('total', 'Total')}>
        {money(order.totalAmount, order.currency)}
      </Row>
      <Row icon={FIELD_ICONS.product} label={t('papa-goods', 'Goods')}>
        {order.lines.length > 0 && (
          <ul className="flex flex-col gap-0.5">
            {order.lines.map((line) => (
              <li key={line.id}>
                {line.name} ×{line.quantity} · {money(line.amount, order.currency)}
              </li>
            ))}
          </ul>
        )}
      </Row>
    </PanelSection>
  );
};
