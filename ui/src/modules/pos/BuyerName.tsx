import type { PosOrder } from '~/lib/types.ts';
import { Owner } from '@/loyalty/Owner.tsx';

/** Who bought: a customer or company, which opens in core's panel, or a team member's card. */
export const BuyerName = ({ order }: { order: Pick<PosOrder, 'buyerType' | 'buyerId'> }) =>
  order.buyerType && order.buyerId ? <Owner type={order.buyerType} id={order.buyerId} /> : null;
