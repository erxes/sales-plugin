import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatMoney, toMajor, toMinor } from '@/lib/money';
import { useCartPrices } from '@/hooks/useCartPrices';
import { cartChangedAtom } from '@/store/cart.store';
import { configAtom, directDiscountLimitAtom } from '@/store/config.store';
import { directDiscountAtom, directIsAmountAtom } from '@/store/order.store';

/** A percent or an amount off what plans and a coupon left of the order, up to the cashier's limit. */
export const DirectDiscount = () => {
  const directDiscountLimit = useAtomValue(directDiscountLimitAtom);
  const currency = useAtomValue(configAtom)?.currency ?? 'MNT';
  const { directBase: total } = useCartPrices();
  const [discount, setDiscount] = useAtom(directDiscountAtom);
  const [isAmount, setIsAmount] = useAtom(directIsAmountAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const [draft, setDraft] = useState<string | null>(null);

  if (!directDiscountLimit) return null;

  const amountLimit = Math.floor((total * directDiscountLimit) / 100);
  const amount = isAmount ? discount : Math.round((total * discount) / 100);
  const percent = total > 0 ? (amount * 100) / total : 0;
  const shown = isAmount ? toMajor(discount, currency) : discount;

  const change = (value: string) => {
    const parsed = Number(value.replace(/,/g, ''));
    const number = Number.isFinite(parsed) ? Math.max(parsed, 0) : 0;

    setDraft(value);
    setDiscount(
      isAmount
        ? Math.min(toMinor(number, currency), amountLimit)
        : Math.min(number, directDiscountLimit),
    );
    setChanged(true);
  };

  const switchKind = (value: string) => {
    const nextIsAmount = value === 'amount';

    setDraft(null);
    setIsAmount(nextIsAmount);
    setDiscount(nextIsAmount ? amount : Number(percent.toFixed(4)));
    setChanged(true);
  };

  return (
    <div>
      <Label htmlFor="directDiscount" className="block pb-2">
        Нэмэх хямдрал оруулах (max:
        {isAmount ? ` ${formatMoney(amountLimit, currency)}` : ` ${directDiscountLimit}%`})
      </Label>
      <div className="flex items-center gap-2">
        <Tabs value={isAmount ? 'amount' : 'percent'} onValueChange={switchKind}>
          <TabsList className="h-10">
            <TabsTrigger value="percent" className="font-black text-base leading-snug w-10">
              %
            </TabsTrigger>
            <TabsTrigger value="amount" className="font-bold text-base leading-snug w-10">
              ₮
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          type="number"
          id="directDiscount"
          placeholder={isAmount ? 'Дүн оруулах' : 'Хувь оруулах'}
          value={draft ?? (shown ? String(shown) : '')}
          onChange={(event) => change(event.target.value)}
          onBlur={() => setDraft(null)}
        />
        <span className="rounded-sm bg-background px-2 py-1 text-xs font-semibold tabular-nums text-foreground shadow-xs whitespace-nowrap">
          {percent.toFixed(4)}%
        </span>
        <span className="rounded-sm bg-background px-2 py-1 text-xs font-semibold tabular-nums text-foreground shadow-xs whitespace-nowrap">
          {formatMoney(amount, currency)}
        </span>
      </div>
    </div>
  );
};
