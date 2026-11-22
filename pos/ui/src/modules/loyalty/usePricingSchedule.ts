import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useEffect, useEffectEvent, useState } from 'react';
import { nextBoundary } from '@/lib/pricingReason';
import { orpc } from '@/lib/orpc';
import { cartAtom } from '@/store/cart.store';
import { activeOrderIdAtom, buyerAtom } from '@/store/order.store';

const POLL_MS = 60_000;
const TICK_MS = 30_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The scheduled pricing plans for the cart's products, asked every minute and right after the
 * soonest window opens or closes, when the cart is priced again too.
 */
export const usePricingSchedule = () => {
  const queryClient = useQueryClient();
  const cart = useAtomValue(cartAtom);
  const buyer = useAtomValue(buyerAtom);
  const orderId = useAtomValue(activeOrderIdAtom);
  const [now, setNow] = useState(() => new Date());
  const productIds = [...new Set(cart.map((item) => item.productId))].toSorted();

  const { data } = useQuery({
    ...orpc.pricing.schedule.queryOptions({
      input: {
        productIds,
        buyerType: buyer?.kind ?? null,
        buyerId: buyer?.id ?? null,
        orderId: orderId ?? undefined,
      },
    }),
    enabled: productIds.length > 0,
    refetchInterval: POLL_MS,
  });

  const statuses = productIds.length ? (data ?? []) : [];
  const boundary = nextBoundary(statuses);

  const crossed = useEffectEvent(async () => {
    setNow(new Date());
    await queryClient.invalidateQueries({ queryKey: orpc.pricing.key() });
    await queryClient.invalidateQueries({ queryKey: orpc.orders.preview.key() });
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!boundary) return;

    const wait = boundary - Date.now() + 1000;

    if (wait <= 0 || wait > DAY_MS) return;

    const timer = setTimeout(() => void crossed(), wait);

    return () => clearTimeout(timer);
  }, [boundary]);

  return { statuses, now, hasOrder: Boolean(orderId) };
};
