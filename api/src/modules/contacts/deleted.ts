import type { DeliveredEvent } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { posOrders } from '#/db/schema/pos.ts';

/** Core's events for a customer or company it deleted, and the kind each names. */
export const CONTACT_DELETED = {
  'core.customer.deleted': 'customer',
  'core.company.deleted': 'company',
} as const;

const isContactDeleted = (type: string): type is keyof typeof CONTACT_DELETED =>
  type in CONTACT_DELETED;

/**
 * A customer or company core deleted: deals and POS orders keep their history and drop the
 * link, as when core no longer has the contact. Running it again changes nothing.
 */
export const forgetDeletedContact = async (event: DeliveredEvent) => {
  const id = event.data.subjectId;

  if (!isContactDeleted(event.type) || !id) return;

  const kind = CONTACT_DELETED[event.type];

  await withOrg(event.organizationId, async (tx) => {
    await tx
      .update(deals)
      .set(kind === 'customer' ? { customerId: null } : { companyId: null })
      .where(eq(kind === 'customer' ? deals.customerId : deals.companyId, id));
    await tx
      .update(deals)
      .set({ brokerType: null, brokerId: null })
      .where(and(eq(deals.brokerType, kind), eq(deals.brokerId, id)));
    await tx
      .update(posOrders)
      .set({ buyerType: null, buyerId: null })
      .where(and(eq(posOrders.buyerType, kind), eq(posOrders.buyerId, id)));
  });
};
