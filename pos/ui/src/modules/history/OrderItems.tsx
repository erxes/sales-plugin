import { PackageIcon } from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { ITEM_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import type { OrderItem } from '@/lib/types';
import { ToneBadge } from './OrderBadges';

const lineAmount = (item: OrderItem) => Math.round(item.unitPrice * item.quantity);

const ItemLine = ({ item, money }: { item: OrderItem; money: (amount: number) => string }) => (
  <div className="flex items-start gap-3 px-1 py-2.5">
    <div className="min-w-0 flex-1">
      <div className="truncate text-[13px] font-medium">{item.name}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {money(item.unitPrice)} × {item.quantity}
        </span>
        <ToneBadge tone="neutral">{ITEM_STATUS_LABELS[item.status]}</ToneBadge>
        {item.isTake && <ToneBadge tone="info">Авч явах</ToneBadge>}
        {item.isPackage && <ToneBadge tone="outline">Сав баглаа</ToneBadge>}
      </div>
    </div>
    <div className="text-right">
      <div className="text-[13px] font-semibold tabular-nums">{money(lineAmount(item))}</div>
      {item.discount > 0 && (
        <div className="text-xs tabular-nums text-destructive">−{money(item.discount)}</div>
      )}
    </div>
  </div>
);

/** The order's lines: price and count, kitchen status, how each goes, then the totals. */
export const OrderItems = ({ items }: { items: OrderItem[] }) => {
  const { currency } = useConfig();
  const money = (amount: number) => formatMoney(amount, currency);

  if (!items.length)
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
        <PackageIcon className="h-8 w-8" strokeWidth={1.5} />
        <span className="text-xs font-medium">Бараа алга</span>
      </div>
    );

  const total = items.reduce((sum, item) => sum + lineAmount(item), 0);
  const discount = items.reduce((sum, item) => sum + item.discount, 0);

  return (
    <div className="flex flex-col">
      <div className="divide-y">
        {items.map((item) => (
          <ItemLine key={item.id} item={item} money={money} />
        ))}
      </div>
      <div className="mt-1 flex flex-col gap-1 border-t px-1 pt-3 text-xs">
        {discount > 0 && (
          <div className="flex justify-between text-muted-foreground">
            <span>Хямдрал</span>
            <span className="tabular-nums">−{money(discount)}</span>
          </div>
        )}
        <div className="flex justify-between text-[13px] font-semibold">
          <span>Барааны дүн</span>
          <span className="tabular-nums">{money(total)}</span>
        </div>
      </div>
    </div>
  );
};
