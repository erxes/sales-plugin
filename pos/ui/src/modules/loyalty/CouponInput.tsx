import { TicketIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { useCoupon } from './useCoupon';

/**
 * The coupon on the order with its campaign, or a field for a code when the POS takes coupons;
 * erxes checks a code, so the field is off while it doesn't answer.
 */
export const CouponInput = () => {
  const { config } = useConfig();
  const online = useOnline();
  const { couponCode, checking, applyCoupon, clearCoupon } = useCoupon();
  const { couponTitle } = useCartPrices();
  const [value, setValue] = useState('');

  if (couponCode) {
    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-sm">
        <span className="flex min-w-0 items-center gap-1.5">
          <TicketIcon className="h-4 w-4 shrink-0" />
          <span className="truncate font-medium">{couponCode}</span>
          {couponTitle && couponTitle !== couponCode && (
            <span className="truncate text-xs text-neutral-500">{couponTitle}</span>
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label="Купон хасах"
          disabled={checking}
          onClick={clearCoupon}
        >
          <XIcon className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  // An order that already holds a code still shows it, so it can be removed.
  if (!config.pos.acceptCoupons) return null;

  const submit = async () => {
    if ((await applyCoupon(value)) !== null) setValue('');
  };

  return (
    <div className="mt-2 flex gap-2">
      <Input
        value={value}
        placeholder={online ? 'Coupon код' : OFFLINE_HINT}
        aria-label="Coupon код"
        disabled={!online}
        className="h-8"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && void submit()}
      />
      <Button
        size="sm"
        variant="outline"
        className="h-8"
        loading={checking}
        disabled={checking || !online || !value.trim()}
        onClick={() => void submit()}
      >
        Хэрэглэх
      </Button>
    </div>
  );
};
