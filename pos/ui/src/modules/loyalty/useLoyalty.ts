import { useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useConfig } from '@/hooks/useConfig';
import { useSettledOrderInput } from '@/hooks/useOrderInput';
import { orpc } from '@/lib/orpc';
import { buyerAtom } from '@/store/order.store';

/**
 * The buyer's loyalty account from erxes: none without a buyer, an account, or the internet. Like
 * the earn preview, it is asked again after a failure, so a blip doesn't leave the row empty.
 */
export const useLoyaltyAccount = () => {
  const buyer = useAtomValue(buyerAtom);

  const { data, isLoading } = useQuery({
    ...orpc.loyalty.account.queryOptions({
      input: { ownerType: buyer?.kind ?? 'customer', ownerId: buyer?.id ?? '' },
    }),
    enabled: Boolean(buyer),
  });

  return { account: buyer ? (data ?? null) : null, loading: Boolean(buyer) && isLoading };
};

/** What paying for the cart would earn the buyer, once the cart settles; none when the POS earns nothing. */
export const useEarnPreview = () => {
  const { config } = useConfig();
  const input = useSettledOrderInput();
  const asks = Boolean(config.pos.earnCampaignId && input.buyerId && input.items.length);

  const { data, error } = useQuery({
    ...orpc.loyalty.earnPreview.queryOptions({ input }),
    enabled: asks,
  });

  return { earn: asks ? (data ?? null) : null, error: asks ? error : null };
};
