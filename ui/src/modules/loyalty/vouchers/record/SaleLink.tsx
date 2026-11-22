import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DealLink } from '@/ebarimt/receipts/ReceiptSource.tsx';
import type { VoucherDetail } from '@/loyalty/vouchers/labels.ts';
import { POS_ORDER_TYPE, useOrder } from '@/pos/record/posRecords.ts';

type Sale = Pick<VoucherDetail['uses'][number], 'targetType' | 'targetId'>;

/** A POS order by its number; a click opens it in core's panel. */
const OrderLink = ({ orderId }: { orderId: string }) => {
  const { t } = useTranslation('sales');
  const { open } = useOpenRecord();
  const order = useOrder(orderId);

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => open({ contentType: POS_ORDER_TYPE, contentId: orderId })}
    >
      {order.data?.number ?? t('pos-order', 'POS order')}
    </Button>
  );
};

/** The sale a voucher is on: its deal or POS order, which opens on top in core's panel. */
export const SaleLink = ({ sale }: { sale: Sale }) =>
  sale.targetType === 'deal' ? (
    <DealLink dealId={sale.targetId} />
  ) : (
    <OrderLink orderId={sale.targetId} />
  );
