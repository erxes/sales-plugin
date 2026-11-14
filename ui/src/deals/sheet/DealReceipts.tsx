import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { MNT } from '../../ebarimt/labels.ts';
import { StatusBadge } from '../../ebarimt/StatusBadge.tsx';
import { paths } from '../../layout/paths.ts';
import { useMoney, useDates } from '../../lib/format.ts';
import { useMe } from '../../lib/me.ts';
import { orpc } from '../../orpc.ts';

const List = ({ dealId }: { dealId: string }) => {
  const money = useMoney();
  const dates = useDates();
  const { t } = useTranslation('sales');

  const receipts = useQuery(
    orpc.ebarimt.receipts.queryOptions({
      input: { contentType: 'deal', contentId: dealId, limit: 20 },
    }),
  );

  const items = receipts.data?.items ?? [];

  if (items.length === 0) return null;

  return (
    <section className="flex flex-col gap-1" aria-labelledby="deal-receipts">
      <h2 id="deal-receipts" className="text-sm font-semibold">
        {t('ebarimt', 'eBarimt')}
      </h2>
      {items.map((receipt) => (
        <Link
          key={receipt.id}
          to={paths.ebarimtReceipt(receipt.id)}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50"
        >
          <span className="flex-1 truncate">
            {receipt.kind === 'return' ? `${t('return', 'Return')} · ` : ''}
            {receipt.billId ?? dates.dateTime(receipt.createdAt)}
          </span>
          <span className="tabular-nums">{money(receipt.totalAmount, MNT)}</span>
          <StatusBadge receipt={receipt} />
        </Link>
      ))}
    </section>
  );
};

/** The deal's tax receipts, each linking to its detail; hidden when there are none. */
export const DealReceipts = ({ dealId }: { dealId: string }) => {
  const me = useMe();

  return me.sees('ebarimt.view') ? <List dealId={dealId} /> : null;
};
