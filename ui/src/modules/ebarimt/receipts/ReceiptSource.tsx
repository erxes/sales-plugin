import { RecordLink } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ReceiptDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { DEAL_TYPE } from '@/deals/record/dealRecord.ts';
import { useEbarimtLabels } from '@/ebarimt/labels.ts';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';

/** The deal a receipt came from: its number and name; a click opens it in core's panel. */
export const DealLink = ({ dealId }: { dealId: string }) => {
  const { t } = useTranslation('sales');
  const deal = useQuery(orpc.deals.get.queryOptions({ input: { id: dealId } }));

  if (!deal.data) {
    return (
      <span className="text-muted-foreground">
        {deal.isPending ? t('loading', 'Loading') : t('deal-not-found', 'A deal you cannot open')}
      </span>
    );
  }

  return (
    <RecordLink record={{ contentType: DEAL_TYPE, contentId: dealId }} look="chip">
      <span className="truncate">
        {[deal.data.number, deal.data.name].filter(Boolean).join(' ')}
      </span>
    </RecordLink>
  );
};

/** A POS order named by its words, such as its number; a click opens it in core's panel. */
export const OrderLink = ({ orderId, children }: { orderId: string; children: ReactNode }) => (
  <RecordLink record={{ contentType: POS_ORDER_TYPE, contentId: orderId }} look="chip">
    <span className="truncate">{children}</span>
  </RecordLink>
);

/** What the receipt was issued for: a deal or a POS order, each opening in core's panel. */
export const ReceiptSource = ({ receipt }: { receipt: ReceiptDetail }) => {
  const labels = useEbarimtLabels();

  if (receipt.contentType === 'deal') return <DealLink dealId={receipt.contentId} />;

  return (
    <OrderLink orderId={receipt.contentId}>{labels.contentType[receipt.contentType]}</OrderLink>
  );
};
