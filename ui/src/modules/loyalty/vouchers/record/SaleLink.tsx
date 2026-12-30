import { useTranslation } from 'react-i18next';
import { DealLink, OrderLink } from '@/ebarimt/receipts/ReceiptSource.tsx';
import type { VoucherDetail } from '@/loyalty/vouchers/labels.ts';
import { useOrder } from '@/pos/record/posRecords.ts';

type Sale = Pick<VoucherDetail['uses'][number], 'targetType' | 'targetId'>;

/** A POS order by its number. */
const NumberedOrder = ({ orderId }: { orderId: string }) => {
  const { t } = useTranslation('sales');
  const order = useOrder(orderId);

  return (
    <OrderLink orderId={orderId}>{order.data?.number ?? t('pos-order', 'POS order')}</OrderLink>
  );
};

/** The sale a voucher is on: its deal or POS order, which opens on top in core's panel. */
export const SaleLink = ({ sale }: { sale: Sale }) =>
  sale.targetType === 'deal' ? (
    <DealLink dealId={sale.targetId} />
  ) : (
    <NumberedOrder orderId={sale.targetId} />
  );
