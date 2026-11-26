import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/modules/record-table/Table';
import { formatNum } from '@/lib/money';
import { cn } from '@/lib/utils';
import type { PaymentRow } from './coverDetails';
import { AmountInput, CoverBlock, Difference } from './coverUi';

const cellInputClass =
  'h-8 rounded-none bg-transparent px-3 hover:bg-accent focus:bg-background focus:shadow-none focus:ring-2 focus:ring-inset focus:ring-primary/40 disabled:hover:bg-transparent';

/** Each payment type but cash: what was sold by it, and the total the cashier counted. */
export const CoverPayments = ({
  rows,
  onCounted,
}: {
  rows: PaymentRow[];
  onCounted: (type: string, counted: number) => void;
}) => (
  <CoverBlock title="Бусад төлбөр" description="Карт, цахим болон бусад төлбөрийн тоолсон дүн">
    <div className="overflow-hidden rounded-lg border-4 border-sidebar bg-sidebar">
      <Table>
        <TableHeader>
          <TableRow className="[&>td]:border-b-0">
            <TableHead className="w-[34%]">Төрөл</TableHead>
            <TableHead className="text-right">Систем</TableHead>
            <TableHead className="text-right">Тоолсон</TableHead>
            <TableHead className="text-right">Зөрүү</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow key={row.type} className={cn(index === 0 && '[&>td]:border-t')}>
              <TableCell className="px-3 font-medium">
                <span className="block truncate">{row.title}</span>
              </TableCell>
              <TableCell className="px-3 text-right tabular-nums text-muted-foreground">
                {formatNum(row.system)}
              </TableCell>
              <TableCell>
                <AmountInput
                  label={`${row.title} тоолсон дүн`}
                  value={row.counted}
                  onChange={(next) => onCounted(row.type, next)}
                  className={cellInputClass}
                />
              </TableCell>
              <TableCell className="px-3 text-right">
                <Difference
                  value={row.system - row.counted}
                  pending={!row.counted && Boolean(row.system)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  </CoverBlock>
);
