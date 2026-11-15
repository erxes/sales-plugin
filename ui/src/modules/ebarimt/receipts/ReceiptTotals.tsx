import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useMoney } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { MNT } from '@/ebarimt/labels.ts';
import type { ReceiptFilters } from './useReceiptFilters.ts';

/** Receipts the filters match, by kind and status, with their amounts. */
export const useReceiptTotals = (filters: ReceiptFilters) =>
  useQuery(orpc.ebarimt.receiptTotals.queryOptions({ input: filters }));

type Rows = NonNullable<ReturnType<typeof useReceiptTotals>['data']>;

/** How many receipts the filters match, for the filter bar. */
export const receiptCount = (rows: Rows) => rows.reduce((total, row) => total + row.receipts, 0);

/**
 * Issued, returned and failed receipts with their amounts, in one line under
 * the list: nothing but the filter bar sits above a list.
 */
export const ReceiptTotals = ({ rows }: { rows: Rows }) => {
  const money = useMoney();
  const { t } = useTranslation('sales');
  const issued = rows.filter((row) => row.kind === 'put' && row.status === 'success');
  const returned = rows.filter((row) => row.kind === 'return' && row.status === 'success');
  const failed = rows.filter((row) => row.status === 'failed');

  const sum = (group: Rows, key: 'receipts' | 'totalAmount' | 'totalVat' | 'totalCityTax') =>
    group.reduce((total, row) => total + row[key], 0);

  const parts = [
    t('issued-total', 'Issued {{count}}: {{amount}}, VAT {{vat}}, city tax {{cityTax}}', {
      count: sum(issued, 'receipts'),
      amount: money(sum(issued, 'totalAmount'), MNT),
      vat: money(sum(issued, 'totalVat'), MNT),
      cityTax: money(sum(issued, 'totalCityTax'), MNT),
    }),
    t('returned-total', 'Returned {{count}}: {{amount}}', {
      count: sum(returned, 'receipts'),
      amount: money(sum(returned, 'totalAmount'), MNT),
    }),
    t('failed-total', 'Failed {{count}}', { count: sum(failed, 'receipts') }),
  ];

  return (
    <p
      aria-label={t('totals', 'Totals')}
      className="shrink-0 border-t px-3 py-2 text-xs text-muted-foreground tabular-nums"
    >
      {parts.join(' · ')}
    </p>
  );
};
