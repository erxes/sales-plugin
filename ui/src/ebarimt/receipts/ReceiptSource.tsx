import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '../../layout/paths.ts';
import type { ReceiptDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { useEbarimtLabels } from '../labels.ts';

/** The deal a receipt came from, linked to its board. */
const DealLink = ({ dealId }: { dealId: string }) => {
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
    <Link
      className="font-medium underline underline-offset-2"
      to={paths.deal(deal.data.pipelineId, dealId)}
    >
      {deal.data.number && <span className="mr-1">{deal.data.number}</span>}
      {deal.data.name}
    </Link>
  );
};

/** What the receipt was issued for: a deal (linked) or a POS order. */
export const ReceiptSource = ({ receipt }: { receipt: ReceiptDetail }) => {
  const labels = useEbarimtLabels();

  if (receipt.contentType === 'deal') return <DealLink dealId={receipt.contentId} />;

  return (
    <span>
      {labels.contentType[receipt.contentType]}{' '}
      <span className="font-mono text-xs">{receipt.contentId}</span>
    </span>
  );
};
