import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useAtom, useSetAtom } from 'jotai';
import { useState } from 'react';
import { useOrderInput } from '@/hooks/useOrderInput';
import { orpc } from '@/lib/orpc';
import { cartChangedAtom } from '@/store/cart.store';
import { couponCodeAtom } from '@/store/order.store';

export const useCoupon = () => {
  const queryClient = useQueryClient();
  const input = useOrderInput();
  const [couponCode, setCouponCode] = useAtom(couponCodeAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const [checking, setChecking] = useState(false);

  const keep = (code: string | null) => {
    setCouponCode(code);
    setChanged(true);
  };

  const applyCoupon = async (raw: string) => {
    const code = raw.trim();

    if (!code) return null;

    if (!input.items.length) {
      keep(code);

      return code;
    }

    setChecking(true);

    try {
      const preview = await queryClient.query(
        orpc.orders.preview.queryOptions({ input: { ...input, couponCode: code } }),
      );

      if (!preview.coupon) {
        toast({
          variant: 'destructive',
          description: preview.couponError ?? `${code}: купон олдсонгүй`,
        });

        return null;
      }

      keep(code);

      return preview.coupon.title;
    } catch (error) {
      toast({
        variant: 'destructive',
        description: error instanceof Error ? error.message : String(error),
      });

      return null;
    } finally {
      setChecking(false);
    }
  };

  return { couponCode, checking, applyCoupon, clearCoupon: () => keep(null) };
};
