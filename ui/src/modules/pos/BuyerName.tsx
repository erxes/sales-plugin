import { Contact } from '~/components/Contact.tsx';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { PosOrder } from '~/lib/types.ts';

/** Who bought: a core customer or company, which opens in core's panel, or a team member. */
export const BuyerName = ({ order }: { order: Pick<PosOrder, 'buyerType' | 'buyerId'> }) => {
  const { buyerType, buyerId } = order;
  const members = useMembers([buyerType === 'user' ? buyerId : null]);

  if (!buyerId) return null;

  if (buyerType === 'customer' || buyerType === 'company') {
    return <Contact type={buyerType} id={buyerId} />;
  }

  return <span className="truncate">{nameOf(members.get(buyerId)) || buyerId}</span>;
};
