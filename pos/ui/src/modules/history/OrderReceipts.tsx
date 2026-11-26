import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ReceiptTextIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { onError } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Receipt } from '@/lib/types';
import { ToneBadge } from './OrderBadges';

const STATUS = {
  pending: { label: 'Илгээж байна', tone: 'warning' },
  success: { label: 'Амжилттай', tone: 'success' },
  failed: { label: 'Алдаатай', tone: 'destructive' },
  unsent: { label: 'Түр баримт', tone: 'neutral' },
} as const satisfies Record<Receipt['status'], { label: string; tone: string }>;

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
      className="h-7 rounded px-2.5 text-[13px] font-medium"
      loading={retry.isPending}
      onClick={() => retry.mutate({ id: receipt.id })}
    >
      Дахин илгээх
    </Button>
  );
};

/** A receipt or return: its state, bill id and amount, why it failed, and sending it again. */
const ReceiptLine = ({ receipt }: { receipt: Receipt }) => {
  const { currency } = useConfig();
  const inactive = Boolean(receipt.inactiveAt) && receipt.kind === 'put';
  const status = STATUS[receipt.status];

  return (
    <div className="flex items-start gap-3 px-1 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium">
          {KIND[receipt.kind]}
          {inactive ? (
            <ToneBadge tone="neutral">Идэвхгүй</ToneBadge>
          ) : (
            <ToneBadge tone={status.tone}>{status.label}</ToneBadge>
          )}
        </div>
        <div className="mt-1 break-all text-xs tabular-nums text-muted-foreground">
          ДДТД: {receipt.billId ?? '—'}
        </div>
        {receipt.error && <p className="mt-1 text-xs text-destructive">{receipt.error}</p>}
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <span className="text-[13px] font-semibold tabular-nums">
          {formatMoney(receipt.totalAmount, currency)}
        </span>
        {receipt.status === 'failed' && !receipt.inactiveAt && <Retry receipt={receipt} />}
      </div>
    </div>
  );
};

/** The order's eBarimt receipts and returns. */
export const OrderReceipts = ({ receipts }: { receipts: Receipt[] }) => {
  if (!receipts.length)
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
        <ReceiptTextIcon className="h-8 w-8" strokeWidth={1.5} />
        <span className="text-xs font-medium">И-баримт алга</span>
      </div>
    );

  return (
    <div className="divide-y">
      {receipts.map((receipt) => (
        <ReceiptLine key={receipt.id} receipt={receipt} />
      ))}
    </div>
  );
};
