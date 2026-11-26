import type { ColumnDef } from '@tanstack/react-table';
import { FolderIcon, HashIcon, LayersIcon, PackageIcon, WalletIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, formatNum } from '@/lib/money';
import { RecordTable } from '@/modules/record-table/RecordTable';
import { RecordTableInlineCell } from '@/modules/record-table/RecordTableInline';
import type { ReportProductTotal } from './reportTotals';

type ProductRow = ReportProductTotal & { rank: number };

const Money = ({ amount }: { amount: number }) => {
  const { currency } = useConfig();

  return formatMoney(amount, currency);
};

const columns: ColumnDef<ProductRow>[] = [
  {
    id: 'rank',
    size: 48,
    enableResizing: false,
    header: () => <RecordTable.InlineHead icon={HashIcon} label="" />,
    cell: ({ row }) => (
      <RecordTableInlineCell className="tabular-nums text-muted-foreground">
        {row.original.rank}
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'name',
    size: 260,
    header: () => <RecordTable.InlineHead icon={PackageIcon} label="Бараа" />,
    cell: ({ row }) => (
      <RecordTableInlineCell className="font-medium">
        <span className="truncate">{row.original.name}</span>
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'category',
    size: 160,
    header: () => <RecordTable.InlineHead icon={FolderIcon} label="Ангилал" />,
    cell: ({ row }) => (
      <RecordTableInlineCell>
        {row.original.category ? (
          <Badge variant="secondary" className="h-6 truncate rounded-sm py-0">
            {row.original.category}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'count',
    size: 100,
    header: () => <RecordTable.InlineHead icon={LayersIcon} label="Тоо" />,
    cell: ({ row }) => (
      <RecordTableInlineCell className="justify-end font-medium tabular-nums">
        {formatNum(row.original.count)}
      </RecordTableInlineCell>
    ),
  },
  {
    id: 'amount',
    size: 140,
    header: () => <RecordTable.InlineHead icon={WalletIcon} label="Дүн" />,
    cell: ({ row }) => (
      <RecordTableInlineCell className="justify-end font-semibold tabular-nums">
        <Money amount={row.original.amount} />
      </RecordTableInlineCell>
    ),
  },
];

/** The products sold, the most taken first. */
export const ReportProductsTable = ({ products }: { products: ReportProductTotal[] }) => (
  <RecordTable.Provider
    columns={columns}
    data={products.map((product, index) => ({ ...product, rank: index + 1 }))}
    tableId="pos_report_products"
  >
    <RecordTable.Scroll>
      <RecordTable>
        <RecordTable.Header />
        <RecordTable.Body>
          <RecordTable.RowList />
        </RecordTable.Body>
      </RecordTable>
    </RecordTable.Scroll>
  </RecordTable.Provider>
);
