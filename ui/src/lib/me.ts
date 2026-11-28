import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

type Action =
  | 'deal.view'
  | 'deal.manage'
  | 'deal.change_prices'
  | 'deal.remove_products'
  | 'deal.archive'
  | 'deal.remove'
  | 'deal.track_time'
  | 'deal.import'
  | 'deal.export'
  | 'board.manage'
  | 'pipeline.manage'
  | 'pos.view'
  | 'pos.manage'
  | 'pos_order.view'
  | 'pos_order.change_payments'
  | 'pos_cover.view'
  | 'pos_cover.manage'
  | 'ebarimt.view'
  | 'ebarimt.manage'
  | 'erkhet.view'
  | 'erkhet.manage'
  | 'loyalty.view'
  | 'loyalty_wallet.manage'
  | 'loyalty_campaign.manage'
  | 'loyalty_assignment.manage'
  | 'loyalty_account.freeze'
  | 'loyalty_account.set_tier'
  | 'loyalty_account.adjust'
  | 'coupon.view'
  | 'coupon.manage'
  | 'coupon.export'
  | 'voucher.view'
  | 'voucher.manage'
  | 'voucher.issue'
  | 'voucher.export'
  | 'pricing.view'
  | 'pricing.manage'
  | 'papa.view'
  | 'papa.send'
  | 'papa.manage';

/** The signed-in member. The API decides; this only hides what it would refuse. */
export const useMe = () => {
  const { data, isPending } = useQuery({ ...orpc.me.queryOptions(), staleTime: 5 * 60_000 });

  const has = (action: Action) => Boolean(data?.permissions.includes(`sales.${action}`));

  return {
    userId: data?.userId,
    /** Not known yet: `can` and `sees` say no until it is. */
    loading: isPending,
    /** May change: a read-only member may still see. */
    can: (action: Action) => Boolean(data?.canChange) && has(action),
    /** May see what `action` covers, in a read-only organisation too. */
    sees: has,
  };
};
