import { addCustomer } from '#/test/fake-core.ts';
import { entriesOf, pointsIn } from '#/test/fake-loyalty-reads.ts';

// What the loyalty tests share: a customer in core, and what core's loyalty holds for them.

export const customerIn = (orgId: string, firstName = 'Bat') => addCustomer(orgId, { firstName });

/** A customer as core's loyalty names an owner. */
export const ownerOf = (customer: { id: string }) => ({
  ownerType: 'customer' as const,
  ownerId: customer.id,
});

/** What the customer may spend in the wallet in core. */
export const pointsOf = (orgId: string, customer: { id: string }, walletId: string) =>
  pointsIn(orgId, ownerOf(customer), walletId).available;

/** What sales wrote in core for the customer, oldest first: each entry's kind and points. */
export const movesOf = (orgId: string, customer: { id: string }) =>
  entriesOf(orgId, ownerOf(customer)).map((entry) => [entry.kind, entry.availableDelta / 100]);
