import { useQueryClient } from '@tanstack/react-query';
import { useAtom, useSetAtom } from 'jotai';
import { useState } from 'react';
import { onError } from '@/components/ui/use-toast';
import { useOrderInput } from '@/hooks/useOrderInput';
import { orpc } from '@/lib/orpc';
import { cartChangedAtom } from '@/store/cart.store';
import { couponCodeAtom } from '@/store/order.store';

/**
 * The order's coupon: a code is checked by pricing the cart with it, and kept only if the sales
 * API takes it. A coupon is a code anyone may hold, so it needs no customer.
 */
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

  /** The campaign's title, or null when the code was refused; an empty cart checks it later. */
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
        onError(preview.couponError ?? `${code}: купон олдсонгүй`);

        return null;
      }

      keep(code);

      return preview.coupon.title;
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));

      return null;
    } finally {
      setChecking(false);
    }
  };

  return { couponCode, checking, applyCoupon, clearCoupon: () => keep(null) };
};
