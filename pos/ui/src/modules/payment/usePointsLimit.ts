import type { Outputs } from '@sales/pos-server';
import { useQuery } from '@tanstack/react-query';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { formatMoney, formatNum } from '@/lib/money';
import { orpc } from '@/lib/orpc';

type Limit = Outputs['loyalty']['spendLimit'];

/** What the points may pay, or why they can't, in one line. */
const hintOf = (limit: Limit, currency: string) => {
  const points = `${formatNum(limit.balance)} оноо`;

  if (limit.blocked === 'frozen') return 'Онооны данс түр хаагдсан';

  if (limit.blocked === 'belowMin') return `${points} · ашиглах доод хэмжээнд хүрээгүй`;

  if (limit.maxAmount <= 0) return `${points} · төлөхөд хүрэлцэхгүй`;

  return `${formatMoney(limit.maxAmount, currency)} хүртэл · ${points}`;
};

/**
 * What the open order may still pay with a points payment type, and the buyer's balance behind
 * it, as erxes counts them: nothing without a buyer, and nothing offline. `hint` says which.
 */
export const usePointsLimit = (type: string) => {
  const { order } = useActiveOrder();
  const { currency } = useConfig();
  const online = useOnline();
  const hasBuyer = Boolean(order?.buyerId);

  const { data, error, isLoading } = useQuery({
    ...orpc.loyalty.spendLimit.queryOptions({ input: { id: order?.id ?? '', type } }),
    enabled: Boolean(order) && hasBuyer && online,
    // Offline it fails at once, so the cashier picks another way to pay without waiting.
    retry: false,
  });

  const hint = !online
    ? OFFLINE_HINT
    : !hasBuyer
      ? 'Харилцагч сонгоогүй'
      : error
        ? error.message
        : data
          ? hintOf(data, currency)
          : 'Оноог шалгаж байна…';

  return {
    limit: online ? (data ?? null) : null,
    maxAmount: online ? (data?.maxAmount ?? 0) : 0,
    loading: online && hasBuyer && isLoading,
    hint,
  };
};
