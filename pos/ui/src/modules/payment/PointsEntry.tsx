import { useSetAtom } from 'jotai';
import { ArrowLeftIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, formatNum } from '@/lib/money';
import { currentPaymentTypeAtom } from '@/store/ui.store';
import { PaymentEntry } from './PaymentEntry';
import { usePointsLimit } from './usePointsLimit';

/**
 * Takes part of the order with the buyer's points, up to what erxes says they may pay; the hub
 * checks the amount with erxes again before it takes it. Erxes takes the points once it has the
 * paid order.
 */
export const PointsEntry = ({ type }: { type: string }) => {
  const { currency } = useConfig();
  const setType = useSetAtom(currentPaymentTypeAtom);
  const { limit, maxAmount, loading, hint } = usePointsLimit(type);

  if (limit && maxAmount > 0) {
    return (
      <PaymentEntry
        max={maxAmount}
        note={`${formatNum(limit.balance)} оноо · 1 оноо = ${formatMoney(limit.pointValue, currency)}`}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-start gap-3 rounded-xl border bg-background p-4">
      <p className="text-sm text-muted-foreground" role="status">
        {hint}
      </p>
      {!loading && (
        <Button size="sm" variant="outline" className="gap-1" onClick={() => setType(null)}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          Өөр хэлбэр
        </Button>
      )}
    </div>
  );
};
