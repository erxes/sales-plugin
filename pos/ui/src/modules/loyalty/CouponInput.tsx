import { IconTicket, IconX } from '@tabler/icons-react';
import { Button, Input, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { useCoupon } from './useCoupon';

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
          <IconTicket className="size-4 shrink-0" />
          <span className="truncate font-medium">{couponCode}</span>
          {couponTitle && couponTitle !== couponCode && (
            <span className="truncate text-xs text-muted-foreground">{couponTitle}</span>
          )}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Купон хасах"
          disabled={checking}
          onClick={clearCoupon}
        >
          <IconX />
        </Button>
      </div>
    );
  }

  if (!config.pos.acceptCoupons) return null;

  const submit = async () => {
    if ((await applyCoupon(value)) !== null) setValue('');
  };

  return (
    <div className="mt-2 flex gap-2">
      <Input
        variant="bordered"
        value={value}
        placeholder={online ? 'Купоны код' : OFFLINE_HINT}
        aria-label="Купоны код"
        disabled={!online}
        className="h-8"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && void submit()}
      />
      <Button
        variant="outline"
        className="h-8"
        disabled={checking || !online || !value.trim()}
        onClick={() => void submit()}
      >
        {checking && <Spinner size="sm" />}
        Хэрэглэх
      </Button>
    </div>
  );
};
