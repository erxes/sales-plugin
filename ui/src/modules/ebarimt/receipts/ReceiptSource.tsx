import { Button, useOpenRecord } from 'erxes-ui';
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
  const { open } = useOpenRecord();
  const deal = useQuery(orpc.deals.get.queryOptions({ input: { id: dealId } }));

  if (!deal.data) {
    return (
      <span className="text-muted-foreground">
        {deal.isPending ? t('loading', 'Loading') : t('deal-not-found', 'A deal you cannot open')}
      </span>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => open({ contentType: DEAL_TYPE, contentId: dealId })}
    >
      {deal.data.number && <span className="mr-1">{deal.data.number}</span>}
      {deal.data.name}
    </Button>
  );
};

/** What the receipt was issued for: a deal or a POS order, each opening in core's panel. */
export const ReceiptSource = ({ receipt }: { receipt: ReceiptDetail }) => {
  const labels = useEbarimtLabels();
  const { open } = useOpenRecord();

  if (receipt.contentType === 'deal') return <DealLink dealId={receipt.contentId} />;

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => open({ contentType: POS_ORDER_TYPE, contentId: receipt.contentId })}
    >
      {labels.contentType[receipt.contentType]}
    </Button>
  );
};
