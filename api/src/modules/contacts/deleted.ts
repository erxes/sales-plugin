import type { DeliveredEvent } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { loyaltySettlements } from '#/db/schema/loyalty.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { restateDealVouchersQuietly, standingOf } from '#/modules/loyalty/vouchers/dealRestate.ts';
import { inSequence } from '#/modules/shared.ts';

/** Core's events for a customer or company it deleted, and the kind each names. */
export const CONTACT_DELETED = {
  'core.customer.deleted': 'customer',
  'core.company.deleted': 'company',
} as const;

const isContactDeleted = (type: string): type is keyof typeof CONTACT_DELETED =>
  type in CONTACT_DELETED;

/** Who restates a deal's vouchers when core deletes its contact, as their history names it. */
const CORE = { userId: 'core' };

/** Of the deals that lost their contact, those still open: neither won, lost nor archived. */
const openOf = async (
  tx: Tx,
  changed: { id: string; stageId: string; archivedAt: Date | null }[],
) => {
  if (!changed.length) return [];

  const rows = await tx
    .select({ id: stages.id, probability: stages.probability })
    .from(stages)
    .where(inArray(stages.id, [...new Set(changed.map((deal) => deal.stageId))]));

  const probabilities = new Map(rows.map((stage) => [stage.id, stage.probability]));

  return changed.flatMap((deal) =>
    standingOf({
      probability: probabilities.get(deal.stageId) ?? '',
      archivedAt: deal.archivedAt,
    }) === 'open'
      ? [deal.id]
      : [],
  );
};

/**
 * A customer or company core deleted: deals and POS orders keep their history and their points,
 * and drop the link, as when core no longer has the contact. Once that commits, each open deal
 * that had it lets go of the vouchers it no longer holds, one deal at a time. Running it again
 * changes nothing.
 */
export const forgetDeletedContact = async (event: DeliveredEvent) => {
  const id = event.data.subjectId;

  if (!isContactDeleted(event.type) || !id) return;

  const kind = CONTACT_DELETED[event.type];
  const orgId = event.organizationId;

  const open = await withOrg(orgId, async (tx) => {
    const changed = await tx
      .update(deals)
      .set(kind === 'customer' ? { customerId: null } : { companyId: null })
      .where(eq(kind === 'customer' ? deals.customerId : deals.companyId, id))
      .returning({ id: deals.id, stageId: deals.stageId, archivedAt: deals.archivedAt });

    await tx
      .update(deals)
      .set({ brokerType: null, brokerId: null })
      .where(and(eq(deals.brokerType, kind), eq(deals.brokerId, id)));

    await tx
      .update(posOrders)
      .set({ buyerType: null, buyerId: null })
      .where(and(eq(posOrders.buyerType, kind), eq(posOrders.buyerId, id)));

    // Their points stand as they are: the sales happened and were paid, and core keeps the
    // account for a contact restored from its trash. Marked, so a restate tells them from a
    // contact a member took off, whose earning goes.
    const s = loyaltySettlements;

    await tx
      .update(s)
      .set({ ownerDeletedAt: new Date() })
      .where(and(eq(s.ownerType, kind), eq(s.ownerId, id), isNull(s.ownerDeletedAt)));

    return openOf(tx, changed);
  });

  await inSequence(open, (dealId) => restateDealVouchersQuietly(orgId, dealId, CORE));
};
