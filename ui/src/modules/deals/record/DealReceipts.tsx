import { useMoney } from 'erxes-ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RecordRows } from '~/components/RecordRows.tsx';
import { MNT } from '@/ebarimt/labels.ts';
import { StatusBadge } from '@/ebarimt/StatusBadge.tsx';
import { paths } from '~/layout/paths.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';

/** The deal's tax receipts, each linking to its detail on the receipts page. */
export const DealReceipts = ({ dealId }: { dealId: string }) => {
  const money = useMoney();
  const dates = useDates();
  const me = useMe();
  const { t } = useTranslation('sales');
  const allowed = me.sees('ebarimt.view');

  const receipts = useQuery({
    ...orpc.ebarimt.receipts.queryOptions({
      input: { contentType: 'deal', contentId: dealId, limit: 20 },
    }),
    enabled: allowed,
  });

  const items = receipts.data?.items ?? [];

  return (
    <RecordRows
      denied={
        !me.loading && !allowed
          ? t('no-receipt-access', 'You don’t have access to eBarimt receipts.')
          : undefined
      }
      loading={me.loading || receipts.isPending}
      error={receipts.error}
      empty={!items.length}
    >
      {items.map((receipt) => (
        <li key={receipt.id}>
          <Link
            to={paths.ebarimtReceipt(receipt.id)}
            className="flex min-h-9 items-center gap-3 rounded-sm px-2 py-1.5 text-sm hover:bg-accent focus-visible:shadow-focus focus-visible:outline-hidden"
          >
            <span className="flex-1 truncate font-medium">
              {receipt.kind === 'return' ? `${t('return', 'Return')} · ` : ''}
              {receipt.billId ?? dates.dateTime(receipt.createdAt)}
            </span>
            <span className="tabular-nums">{money(receipt.totalAmount, MNT)}</span>
            <StatusBadge receipt={receipt} />
          </Link>
        </li>
      ))}
    </RecordRows>
  );
};
