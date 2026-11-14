import { nameOf, useCompanies, useCustomers, useMembers } from '../lib/people.ts';
import type { PosOrder } from '../lib/types.ts';

/** Who bought: a core customer or company, or a team member. */
export const BuyerName = ({ order }: { order: Pick<PosOrder, 'buyerType' | 'buyerId'> }) => {
  const { buyerType, buyerId } = order;
  const customers = useCustomers([buyerType === 'customer' ? buyerId : null]);
  const companies = useCompanies([buyerType === 'company' ? buyerId : null]);
  const members = useMembers([buyerType === 'user' ? buyerId : null]);

  if (!buyerId) return null;

  const people = { customer: customers, company: companies, user: members };
  const buyer = buyerType ? people[buyerType].get(buyerId) : undefined;

  return <span className="truncate">{nameOf(buyer) || buyerId}</span>;
};
