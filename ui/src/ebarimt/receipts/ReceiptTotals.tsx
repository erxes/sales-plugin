import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMoney } from '../../lib/format.ts';
import { orpc } from '../../orpc.ts';
import { MNT } from '../labels.ts';
import type { ReceiptFilterState } from './useReceiptFilters.ts';

const Tile = ({ label, value, detail }: { label: string; value: string; detail?: string }) => (
  <div className="flex min-w-36 flex-col gap-0.5 rounded-lg border px-3 py-2">
    <span className="text-xs text-muted-foreground">{label}</span>
    <span className="text-base font-semibold tabular-nums">{value}</span>
    {detail && <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>}
  </div>
);

/** Issued, returned and failed receipts the filters match, with their amounts. */
export const ReceiptTotals = ({ filters }: { filters: ReceiptFilterState['filters'] }) => {
  const money = useMoney();
  const { t } = useTranslation('sales');
  const totals = useQuery(orpc.ebarimt.receiptTotals.queryOptions({ input: filters }));

  if (totals.isPending) return <Skeleton className="mx-3 mt-3 h-16" />;

  if (!totals.data) return null;

  const rows = totals.data;
  const issued = rows.filter((row) => row.kind === 'put' && row.status === 'success');
  const returned = rows.filter((row) => row.kind === 'return' && row.status === 'success');
  const failed = rows.filter((row) => row.status === 'failed');

  const sum = (group: typeof rows, key: 'receipts' | 'totalAmount' | 'totalVat' | 'totalCityTax') =>
    group.reduce((total, row) => total + row[key], 0);

  return (
    <section className="flex flex-wrap gap-2 px-3 pt-3" aria-label={t('totals', 'Totals')}>
      <Tile
        label={t('issued-receipts', 'Issued: {{count}}', { count: sum(issued, 'receipts') })}
        value={money(sum(issued, 'totalAmount'), MNT)}
        detail={t('vat-and-city-tax', 'VAT {{vat}}, city tax {{cityTax}}', {
          vat: money(sum(issued, 'totalVat'), MNT),
          cityTax: money(sum(issued, 'totalCityTax'), MNT),
        })}
      />
      <Tile
        label={t('returned-receipts', 'Returned: {{count}}', { count: sum(returned, 'receipts') })}
        value={money(sum(returned, 'totalAmount'), MNT)}
      />
      <Tile label={t('failed-receipts', 'Failed')} value={String(sum(failed, 'receipts'))} />
    </section>
  );
};
