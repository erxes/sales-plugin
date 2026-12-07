import type { Outputs } from '@sales/pos-server';
import { useQuery } from '@tanstack/react-query';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { formatMoney, formatNum } from '@/lib/money';
import { orpc } from '@/lib/orpc';

type Limit = Outputs['loyalty']['spendLimit'];

/** Why core's quote lets the wallet pay nothing of the order, after the buyer's points. */
const BLOCKED: Record<NonNullable<Limit['blocked']>, string> = {
  frozen: 'Онооны данс түр хаагдсан',
  closed: 'Онооны данс хаагдсан',
  archived: 'Хэтэвч архивлагдсан',
  minBalance: 'ашиглах доод хэмжээнд хүрээгүй',
  maxShare: 'энэ захиалгад оноогоор төлөх хувь хүрэлцэхгүй',
  step: 'нэг алхамд хүрэхгүй',
  empty: 'төлөхөд хүрэлцэхгүй',
};

const hintOf = (limit: Limit, currency: string) => {
  const points = `${formatNum(limit.balance)} оноо`;

  if (limit.blocked === 'frozen' || limit.blocked === 'closed' || limit.blocked === 'archived') {
    return BLOCKED[limit.blocked];
  }

  if (limit.maxAmount <= 0) return `${points} · ${BLOCKED[limit.blocked ?? 'empty']}`;

  return `${formatMoney(limit.maxAmount, currency)} хүртэл · ${points}`;
};

export const usePointsLimit = (type: string) => {
  const { order } = useActiveOrder();
  const { currency } = useConfig();
  const online = useOnline();
  const hasBuyer = Boolean(order?.buyerId);

  const { data, error } = useQuery({
    ...orpc.loyalty.spendLimit.queryOptions({ input: { id: order?.id ?? '', type } }),
    enabled: Boolean(order) && hasBuyer && online,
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
    hint,
  };
};
