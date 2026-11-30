import { IconGift } from '@tabler/icons-react';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, formatNum } from '@/lib/money';
import { PaymentEntry } from './PaymentEntry';
import { usePointsLimit } from './usePointsLimit';

export const PointsEntry = ({ type }: { type: string }) => {
  const { currency } = useConfig();
  const { limit, maxAmount, hint } = usePointsLimit(type);

  if (limit && maxAmount > 0) {
    return (
      <PaymentEntry
        max={maxAmount}
        note={`${formatNum(limit.balance)} оноо · 1 оноо = ${formatMoney(limit.pointValue, currency)}`}
      />
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-lg border bg-background px-4 py-3 shadow-xs">
      <span className="flex size-10 flex-none items-center justify-center rounded-md bg-primary/10 text-primary-text">
        <IconGift className="size-5" />
      </span>
      <p className="text-sm text-muted-foreground" role="status">
        {hint}
      </p>
    </div>
  );
};
