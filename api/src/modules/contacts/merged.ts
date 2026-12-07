import type { DeliveredEvent } from '@erxes/plugin-sdk';
import { and, type Column, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { loyaltyAssignmentAwards, loyaltyAssignments } from '#/db/schema/assignments.ts';
import { contactMerges } from '#/db/schema/contacts.ts';
import { couponUses, coupons } from '#/db/schema/coupons.ts';
import { deals } from '#/db/schema/deals.ts';
import { loyaltySettlements, loyaltyTierSets } from '#/db/schema/loyalty.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { pricingPlans } from '#/db/schema/pricing.ts';
import { vouchers } from '#/db/schema/vouchers.ts';
import { logger } from '#/logger.ts';
import { queueRestate } from '#/modules/loyalty/scores/jobs.ts';
import { mapInSequence } from '#/modules/shared.ts';

// Core merged customers or companies into one: it moved their points to the kept one's account
// and closes the others', refusing any write that names them (409 ACCOUNT_CLOSED). Every record
// sales keeps that names a merged-away contact (deals, POS orders, vouchers, coupons, assignments,
// pricing plans, points keys) names the kept one instead, and each deal and POS
// order whose points that touches is restated on the kept owner. Core's settle for the kept
// owner counts the merged accounts' entries, so a restate moves only the difference. The merge is
// kept too: a till that took a sale before it names the merged-away buyer (`keptContactId`).

/** Core's events for customers or companies it merged, and the kind each names. */
const CONTACT_MERGED = {
  'core.customer.merged': 'customer',
  'core.company.merged': 'company',
} as const;

type Kind = (typeof CONTACT_MERGED)[keyof typeof CONTACT_MERGED];

const isContactMerged = (type: string): type is keyof typeof CONTACT_MERGED =>
  type in CONTACT_MERGED;

const Payload = z.object({ mergedIds: z.array(z.string().min(1)) });

const Target = z.object({ targetType: z.enum(['deal', 'pos_order']), targetId: z.string() });

/**
 * The merged-away owner's keys go to the kept one. A key both hold takes the sum, which is what
 * core's settle now counts for it, and so does what it stood at before a lease; the error core
 * gave the closed account goes.
 */
const moveSettlements = async (tx: Tx, kind: Kind, from: string, into: string) => {
  const s = loyaltySettlements;

  const { rows } = await tx.execute(sql`
    insert into ${s} (id, org_id, target_type, target_id, wallet_id, owner_type, owner_id,
      direction, rule_ref, points, amount, wanted_amount, wanted_at, prior_points, prior_amount,
      earn_basis)
    select gen_random_uuid()::text, org_id, target_type, target_id, wallet_id, owner_type, ${into},
      direction, rule_ref, points, amount, wanted_amount, wanted_at, prior_points, prior_amount,
      earn_basis
    from ${s}
    where owner_type = ${kind} and owner_id = ${from}
    on conflict (org_id, target_type, target_id, wallet_id, owner_type, owner_id, direction, rule_ref)
    do update set
      points = ${s}.points + excluded.points,
      amount = ${s}.amount + excluded.amount,
      wanted_amount = coalesce(${s}.wanted_amount, excluded.wanted_amount),
      wanted_at = coalesce(${s}.wanted_at, excluded.wanted_at),
      prior_points = case when coalesce(${s}.wanted_at, excluded.wanted_at) is not null
        then coalesce(${s}.prior_points, ${s}.points)
          + coalesce(excluded.prior_points, excluded.points) end,
      prior_amount = case when coalesce(${s}.wanted_at, excluded.wanted_at) is not null
        then coalesce(${s}.prior_amount, ${s}.amount)
          + coalesce(excluded.prior_amount, excluded.amount) end,
      earn_basis = coalesce(${s}.earn_basis, excluded.earn_basis),
      error = null,
      updated_at = now()
    returning target_type as "targetType", target_id as "targetId"
  `);

  await tx.delete(s).where(and(eq(s.ownerType, kind), eq(s.ownerId, from)));

  return z.array(Target).parse(rows);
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

/** The tier a record's rule set the merged-away contact counts as set for the kept one. */
const moveTierSets = async (tx: Tx, kind: Kind, from: string, into: string) => {
  const t = loyaltyTierSets;

  await tx.execute(sql`
    update ${t} set owner_id = ${into}, updated_at = now()
    where owner_type = ${kind} and owner_id = ${from}
      and not exists (
        select 1 from ${t} kept
        where kept.target_type = ${t}.target_type and kept.target_id = ${t}.target_id
          and kept.wallet_id = ${t}.wallet_id
          and kept.owner_type = ${kind} and kept.owner_id = ${into})
  `);

  await tx.delete(t).where(and(eq(t.ownerType, kind), eq(t.ownerId, from)));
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

/** Moves what names `from` to `into`; the deals and POS orders whose points that touches. */
const moveContact = async (tx: Tx, kind: Kind, from: string, into: string) => {
  const dealIds = await tx
    .update(deals)
    .set(kind === 'customer' ? { customerId: into } : { companyId: into })
    .where(eq(kind === 'customer' ? deals.customerId : deals.companyId, from))
    .returning({ id: deals.id });

  await tx
    .update(deals)
    .set({ brokerId: into })
    .where(and(eq(deals.brokerType, kind), eq(deals.brokerId, from)));

  const orderIds = await tx
    .update(posOrders)
    .set({ buyerId: into })
    .where(and(eq(posOrders.buyerType, kind), eq(posOrders.buyerId, from)))
    .returning({ id: posOrders.id });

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
  await moveTierSets(tx, kind, from, into);
  await movePricing(tx, kind, from, into);

  return [
    ...dealIds.map(({ id }) => ({ targetType: 'deal' as const, targetId: id })),
    ...orderIds.map(({ id }) => ({ targetType: 'pos_order' as const, targetId: id })),
    ...(await moveSettlements(tx, kind, from, into)),
  ];
};

/**
 * `core.customer.merged` or `core.company.merged`: everything that named the merged-away
 * contacts names the kept one, and each deal and POS order it touches is restated in a job once
 * that commits. Running it again changes nothing.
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

  await withOrg(orgId, async (tx) => {
    const touched = (
      await mapInSequence(merged, async (from) => {
        await keepMerge(tx, orgId, kind, from, into);

        return moveContact(tx, kind, from, into);
      })
    ).flat();

    const targets = new Map(
      touched.map((target) => [`${target.targetType}:${target.targetId}`, target]),
    );

    await mapInSequence([...targets.values()], (target) => queueRestate(tx, orgId, target));
  });
};
