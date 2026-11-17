import { IconPencil } from '@tabler/icons-react';
import { Button, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '~/components/DetailRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { PaymentType, PosOrderDetail } from '~/lib/types.ts';
import { ChangePayments } from './ChangePayments.tsx';

const Amount = ({
  label,
  amount,
  currency,
}: {
  label: string;
  amount: number;
  currency: string;
}) => {
  const money = useMoney();

  return (
    <DetailRow label={label} icon={FIELD_ICONS.payment}>
      <span className="tabular-nums">{money(amount, currency)}</span>
    </DetailRow>
  );
};

/** What a returned order gave back. */
const Refund = ({ order, titles }: { order: PosOrderDetail; titles: Map<string, string> }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();
  const { returnInfo, currency } = order;

  if (!returnInfo) return null;

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-muted-foreground">
        {t('returned-at', 'Returned {{date}}', { date: dates.dateTime(returnInfo.returnedAt) })}
        {returnInfo.description ? `: ${returnInfo.description}` : ''}
      </p>
      <section aria-label={t('refund', 'Refund')} className="flex flex-col gap-1">
        <Amount label={t('cash', 'Cash')} amount={returnInfo.cashAmount} currency={currency} />
        {returnInfo.paidAmounts.map((paid) => (
          <Amount
            key={paid.type}
            label={titles.get(paid.type) ?? paid.type}
            amount={paid.amount}
            currency={currency}
          />
        ))}
      </section>
    </div>
  );
};

/** How the order was paid, and changing it when a member may. */
export const OrderPayments = ({
  order,
  paymentTypes,
}: {
  order: PosOrderDetail;
  paymentTypes: PaymentType[];
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const titles = new Map(paymentTypes.map((type) => [type.type, type.title]));
  const { currency } = order;

  const canChange =
    me.can('pos_order.change_payments') && Boolean(order.paidAt) && order.status !== 'return';

  return (
    <section className="flex flex-col gap-2" aria-labelledby="order-payments">
      <span className="flex items-center justify-between">
        <h3 id="order-payments" className="text-sm font-semibold">
          {t('payments', 'Payments')}
        </h3>
        {canChange && !editing && (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            <IconPencil className="size-4" />
            {t('change-payments', 'Change payments')}
          </Button>
        )}
      </span>
      {editing ? (
        <ChangePayments
          order={order}
          paymentTypes={paymentTypes}
          onDone={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-col gap-1">
          <Amount label={t('cash', 'Cash')} amount={order.cashAmount} currency={currency} />
          <Amount label={t('card', 'Card')} amount={order.mobileAmount} currency={currency} />
          {order.paidAmounts.map((paid) => (
            <Amount
              key={paid.type}
              label={titles.get(paid.type) ?? paid.type}
              amount={paid.amount}
              currency={currency}
            />
          ))}
        </div>
      )}
      <Refund order={order} titles={titles} />
    </section>
  );
};
