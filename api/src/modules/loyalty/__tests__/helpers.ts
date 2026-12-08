import { addCustomer } from '#/test/fake-core.ts';
import { balanceIn, movesIn } from '#/test/fake-loyalty.ts';

// What the loyalty tests share: a customer in core, and what core's loyalty holds for them.

export const customerIn = (orgId: string, firstName = 'Bat') => addCustomer(orgId, { firstName });

/** A customer as core's loyalty names an owner. */
export const ownerOf = (customer: { id: string }) => ({
  ownerType: 'customer' as const,
  ownerId: customer.id,
});

/** What the customer holds in the programme in core. */
export const pointsOf = (orgId: string, customer: { id: string }, programId: string) =>
  balanceIn(orgId, ownerOf(customer), programId).balance;

/** What sales wrote in core for the customer, oldest first: each entry's kind and points. */
export const movesOf = (orgId: string, customer: { id: string }) =>
  movesIn(orgId, ownerOf(customer));
