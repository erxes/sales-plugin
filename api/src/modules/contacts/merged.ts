import type { DeliveredEvent } from '@erxes/plugin-sdk';
import { and, type Column, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { loyaltyAssignmentAwards, loyaltyAssignments } from '#/db/schema/assignments.ts';
import { contactMerges } from '#/db/schema/contacts.ts';
import { couponUses, coupons } from '#/db/schema/coupons.ts';
import { deals } from '#/db/schema/deals.ts';
import { loyaltySalePoints } from '#/db/schema/loyalty.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { pricingPlans } from '#/db/schema/pricing.ts';
import { vouchers } from '#/db/schema/vouchers.ts';
import { logger } from '#/logger.ts';
import { queueRestate } from '#/modules/loyalty/scores/jobs.ts';
import { inSequence } from '#/modules/shared.ts';

// Core merged customers or companies into one: it moved the others' points and their history to
// the kept one, and the others are gone. Every record sales keeps that names a merged-away contact
// (deals, POS orders, vouchers, coupons, assignments, pricing plans, what records stand at in
// core) names the kept one instead, so what sales and core hold for a record still match. The
// merge is kept too: a till that took a sale before it names the merged-away buyer
// (`keptContactId`).

/** Core's events for customers or companies it merged, and the kind each names. */
const CONTACT_MERGED = {
  'core.customer.merged': 'customer',
  'core.company.merged': 'company',
} as const;

type Kind = (typeof CONTACT_MERGED)[keyof typeof CONTACT_MERGED];

const isContactMerged = (type: string): type is keyof typeof CONTACT_MERGED =>
  type in CONTACT_MERGED;

const Payload = z.object({ mergedIds: z.array(z.string().min(1)) });

/**
 * What records stood at for the merged-away contact stands for the kept one, as core moved their
 * entries: points and money add up where both stood on one record, and a tier the record set stays
 * the kept one's. Once this commits, each record is restated: core refuses writes for the
 * merged-away contact, so what a restate wanted before sales heard of the merge may be missing.
 */
const moveSalePoints = async (tx: Tx, orgId: string, kind: Kind, from: string, into: string) => {
  const p = loyaltySalePoints;

  const records = await tx
    .selectDistinct({ targetType: p.targetType, targetId: p.targetId })
    .from(p)
    .where(and(eq(p.ownerType, kind), eq(p.ownerId, from)));

  await tx.execute(sql`
    insert into ${p} (id, org_id, target_type, target_id, kind, ref, program_id, owner_type,
      owner_id, points, amount, basis, tier)
    select gen_random_uuid()::text, org_id, target_type, target_id, kind, ref, program_id,
      owner_type, ${into}, points, amount, basis, tier
    from ${p}
    where owner_type = ${kind} and owner_id = ${from}
    on conflict (org_id, target_type, target_id, kind, ref, owner_type, owner_id)
    do update set
      points = ${p}.points + excluded.points,
      amount = ${p}.amount + excluded.amount,
      basis = coalesce(${p}.basis, excluded.basis),
      tier = coalesce(${p}.tier, excluded.tier),
      updated_at = now()
  `);

  await tx.delete(p).where(and(eq(p.ownerType, kind), eq(p.ownerId, from)));
  await inSequence(records, (record) => queueRestate(tx, orgId, record));
};

/** An owner gets an assignment once: the kept one keeps theirs, and the merged one's goes. */
const moveAwards = async (tx: Tx, kind: Kind, from: string, into: string) => {
  const a = loyaltyAssignmentAwards;

  await tx.execute(sql`
    update ${a} set owner_id = ${into}, updated_at = now()
    where owner_type = ${kind} and owner_id = ${from}
      and not exists (
        select 1 from ${a} kept
        where kept.assignment_id = ${a}.assignment_id
          and kept.owner_type = ${kind} and kept.owner_id = ${into})
  `);

  await tx.delete(a).where(and(eq(a.ownerType, kind), eq(a.ownerId, from)));
};

/** A list of contact ids naming `into` where it named `from`, once. */
const renamed = (ids: Column, from: string, into: string) =>
  sql<string[]>`case when ${into} = any(${ids}) then array_remove(${ids}, ${from})
    else array_replace(${ids}, ${from}, ${into}) end`;

/** A pricing plan for the merged-away contact, as buyer or broker, holds for the kept one. */
const movePricing = (tx: Tx, kind: Kind, from: string, into: string) => {
  const p = pricingPlans;

  const [ids, brokerIds] =
    kind === 'customer' ? [p.customerIds, p.brokerCustomerIds] : [p.companyIds, p.brokerCompanyIds];

  const moved = renamed(ids, from, into);
  const brokers = renamed(brokerIds, from, into);

  return tx
    .update(p)
    .set(
      kind === 'customer'
        ? { customerIds: moved, brokerCustomerIds: brokers }
        : { companyIds: moved, brokerCompanyIds: brokers },
    )
    .where(or(sql`${from} = any(${ids})`, sql`${from} = any(${brokerIds})`));
};

/** An assignment picked for the merged-away contact reaches the kept one. */
const moveAssignments = (tx: Tx, kind: Kind, from: string, into: string) => {
  const a = loyaltyAssignments;

  return tx
    .update(a)
    .set({ ownerIds: renamed(a.ownerIds, from, into), updatedAt: new Date() })
    .where(and(eq(a.ownerType, kind), sql`${from} = any(${a.ownerIds})`));
};

/** Keeps that `from` is `into` now, as are the contacts merged into `from` before. */
const keepMerge = async (tx: Tx, orgId: string, kind: Kind, from: string, into: string) => {
  const m = contactMerges;

  await tx
    .update(m)
    .set({ keptId: into })
    .where(and(eq(m.contactType, kind), eq(m.keptId, from)));

  await tx
    .insert(m)
    .values({ orgId, contactType: kind, mergedId: from, keptId: into })
    .onConflictDoUpdate({ target: [m.orgId, m.contactType, m.mergedId], set: { keptId: into } });
};

/** Moves what names `from` to `into`. */
const moveContact = async (tx: Tx, orgId: string, kind: Kind, from: string, into: string) => {
  await tx
    .update(deals)
    .set(kind === 'customer' ? { customerId: into } : { companyId: into })
    .where(eq(kind === 'customer' ? deals.customerId : deals.companyId, from));

  await tx
    .update(deals)
    .set({ brokerId: into })
    .where(and(eq(deals.brokerType, kind), eq(deals.brokerId, from)));

  await tx
    .update(posOrders)
    .set({ buyerId: into })
    .where(and(eq(posOrders.buyerType, kind), eq(posOrders.buyerId, from)));

  await tx
    .update(vouchers)
    .set({ ownerId: into })
    .where(and(eq(vouchers.ownerType, kind), eq(vouchers.ownerId, from)));

  await tx
    .update(coupons)
    .set({ ownerId: into })
    .where(and(eq(coupons.ownerType, kind), eq(coupons.ownerId, from)));

  await tx
    .update(couponUses)
    .set({ ownerId: into })
    .where(and(eq(couponUses.ownerType, kind), eq(couponUses.ownerId, from)));

  await moveAwards(tx, kind, from, into);
  await moveAssignments(tx, kind, from, into);
  await movePricing(tx, kind, from, into);
  await moveSalePoints(tx, orgId, kind, from, into);
};

/**
 * `core.customer.merged` or `core.company.merged`: everything that named the merged-away
 * contacts names the kept one. Running it again changes nothing.
 */
export const followMergedContact = async (event: DeliveredEvent) => {
  const into = event.data.subjectId;

  if (!isContactMerged(event.type) || !into) return;

  const kind = CONTACT_MERGED[event.type];
  const orgId = event.organizationId;
  const payload = Payload.safeParse(event.data.payload);

  if (!payload.success) {
    logger.error({ orgId, eventId: event.id, err: payload.error }, 'contact merge payload invalid');

    return;
  }

  const merged = payload.data.mergedIds.filter((id) => id !== into);

  await withOrg(orgId, (tx) =>
    inSequence(merged, async (from) => {
      await keepMerge(tx, orgId, kind, from, into);
      await moveContact(tx, orgId, kind, from, into);
    }),
  );
};
