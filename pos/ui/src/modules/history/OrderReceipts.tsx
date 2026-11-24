import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { onError } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatNum, toMajor } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Receipt } from '@/lib/types';

const STATUS: Record<Receipt['status'], string> = {
  pending: 'Илгээж байна',
  success: 'Амжилттай',
  failed: 'Алдаатай',
  unsent: 'Түр баримт',
};

const KIND: Record<Receipt['kind'], string> = { put: 'Баримт', return: 'Буцаалт' };

/** Sends a failed receipt or return to PosAPI again. */
const Retry = ({ receipt }: { receipt: Receipt }) => {
  const queryClient = useQueryClient();

  const retry = useMutation(
    orpc.receipts.retry.mutationOptions({
      onSuccess: async (after) => {
        await queryClient.invalidateQueries({ queryKey: orpc.receipts.key() });

        if (after.status === 'failed') onError(after.error ?? 'И-баримт дахин гарсангүй');
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <Button
      size="sm"
      variant="outline"
      className="h-7"
      loading={retry.isPending}
      onClick={() => retry.mutate({ id: receipt.id })}
    >
      Дахин илгээх
    </Button>
  );
};

/**
 * The order's eBarimt receipts and returns: each one's state, bill and amount, why it failed, and
 * a failed one sent again.
 */
export const OrderReceipts = ({ orderId }: { orderId: string }) => {
  const { currency } = useConfig();

  const { data: receipts = [] } = useQuery(
    orpc.receipts.ofOrder.queryOptions({ input: { orderId } }),
  );

  if (!receipts.length) return null;

  return (
    <div>
      <CardTitle className="pb-1">И-баримт</CardTitle>
      <div className="rounded-lg border">
        <Table>
          <TableHeader className="border-b">
            <TableRow>
              <TableHead className="h-8">Төрөл</TableHead>
              <TableHead className="h-8">Төлөв</TableHead>
              <TableHead className="h-8">ДДТД</TableHead>
              <TableHead className="h-8">Дүн</TableHead>
              <TableHead className="h-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {receipts.map((receipt) => (
              <TableRow className="border-b" key={receipt.id}>
                <TableCell className="h-8">{KIND[receipt.kind]}</TableCell>
                <TableCell className="h-8">
                  {receipt.inactiveAt && receipt.kind === 'put'
                    ? 'Идэвхгүй'
                    : STATUS[receipt.status]}
                  {receipt.error && <p className="text-xs text-destructive">{receipt.error}</p>}
                </TableCell>
                <TableCell className="h-8 break-all">{receipt.billId ?? '-'}</TableCell>
                <TableCell className="h-8">
                  {formatNum(toMajor(receipt.totalAmount, currency))}
                </TableCell>
                <TableCell className="h-8 text-right">
                  {receipt.status === 'failed' && !receipt.inactiveAt && (
                    <Retry receipt={receipt} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
