import { and, eq, isNotNull, or } from 'drizzle-orm';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { goneFromCore, notFound } from '#/modules/shared.ts';
import type { Owner, PointOwner } from '../schemas.ts';
import { pointsPaid } from './pointPayments.ts';
import type { Purchase } from './schemas.ts';
import type { PointsRow, Target } from './standing.ts';

// What a deal or a POS order is to loyalty: a purchase (its amounts and items), its owner, and
// the payments it made with points. Loyalty's own logic reads only what these return.

/** A deal's customer earns its points and pays with theirs; a deal with only a company, its. */
export const dealOwner = (deal: {
  customerId: string | null;
  companyId: string | null;
}): PointOwner | null => {
  if (deal.customerId) return { ownerType: 'customer', ownerId: deal.customerId };

  return deal.companyId ? { ownerType: 'company', ownerId: deal.companyId } : null;
};

type Standing = Pick<PointsRow, 'kind' | 'ownerType' | 'ownerId' | 'points'>;

/** The contact (of `type`) the record's earnings and payments name, the one they hold most for. */
const namedIn = (rows: Standing[], type?: PointOwner['ownerType']): PointOwner | null => {
  const [row] = rows
    .filter((candidate) => candidate.kind !== 'tier' && (!type || candidate.ownerType === type))
    .toSorted((a, b) => b.points - a.points);

  return row ? { ownerType: row.ownerType, ownerId: row.ownerId } : null;
};

/**
 * Whether core deleted the contact: core answers 404 for a contact in its trash, and a merged-away
 * id with the contact it kept.
 */
const deletedInCore = async (orgId: string, contact: PointOwner) => {
  const contacts = core.forOrg(orgId);

  const found =
    contact.ownerType === 'customer'
      ? await contacts.customers.get({ id: contact.ownerId }).catch(goneFromCore('customers'))
      : await contacts.companies.get({ id: contact.ownerId }).catch(goneFromCore('companies'));

  return found === null;
};

/** The contact of `type` the rows name, while core has deleted them. */
const deletedNamedIn = async (orgId: string, rows: Standing[], type: PointOwner['ownerType']) => {
  const named = namedIn(rows, type);

  return named && (await deletedInCore(orgId, named)) ? named.ownerId : null;
};

/**
 * A deal's customer and company as its points know them (`rows`, what it stands at): a place
 * the deal left empty as core deleted its contact keeps that contact, so what they paid and earned
 * stays theirs until a contact takes it. A contact a member took off is the deal's no longer.
 */
export const dealPointContacts = async (
  orgId: string,
  deal: { customerId: string | null; companyId: string | null },
  rows: Standing[],
) => ({
  customerId: deal.customerId ?? (await deletedNamedIn(orgId, rows, 'customer')),
  companyId: deal.companyId ?? (await deletedNamedIn(orgId, rows, 'company')),
});

/** A deal's customer and company. */
export const dealContacts = (deal: {
  customerId: string | null;
  companyId: string | null;
}): PointOwner[] => [
  ...(deal.customerId ? [{ ownerType: 'customer' as const, ownerId: deal.customerId }] : []),
  ...(deal.companyId ? [{ ownerType: 'company' as const, ownerId: deal.companyId }] : []),
];

/** An order's buyer, a customer or a company, earns its points and pays with theirs. */
const orderOwner = (order: {
  buyerType: Owner['ownerType'] | null;
  buyerId: string | null;
}): PointOwner | null =>
  (order.buyerType === 'customer' || order.buyerType === 'company') && order.buyerId
    ? { ownerType: order.buyerType, ownerId: order.buyerId }
    : null;

/** An order's buyer as its points know them: with none, the one its rows name (`dealPointContacts`). */
export const orderPointOwner = (order: Parameters<typeof orderOwner>[0], rows: Standing[]) =>
  orderOwner(order) ?? namedIn(rows);

/** The deal with its pipeline's payment types and where it stands; undefined once removed. */
export const dealOf = async (tx: Tx, dealId: string) => {
  const [deal] = await tx
    .select({
      id: deals.id,
      name: deals.name,
      number: deals.number,
      stageId: deals.stageId,
      customerId: deals.customerId,
      companyId: deals.companyId,
      payments: deals.payments,
      totalAmount: deals.totalAmount,
      currency: deals.currency,
      archivedAt: deals.archivedAt,
      probability: stages.probability,
      pipelineId: pipelines.id,
      boardId: pipelines.boardId,
      paymentTypes: pipelines.paymentTypes,
    })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(eq(deals.id, dealId));

  return deal;
};

export type DealForPoints = NonNullable<Awaited<ReturnType<typeof dealOf>>>;

/**
 * A deal a POS order made (its sale deal or a delivery's): the order earned what the purchase
 * earns, under its POS's campaign, so the deal earns nothing and sets no tier.
 */
export const madeByOrder = async (tx: Tx, dealId: string) => {
  const [order] = await tx
    .select({ id: posOrders.id })
    .from(posOrders)
    .where(or(eq(posOrders.dealId, dealId), eq(posOrders.deliveryDealId, dealId)))
    .limit(1);

  return order !== undefined;
};

export const dealForPoints = async (tx: Tx, dealId: string) => {
  const deal = await dealOf(tx, dealId);

  if (!deal) throw notFound('deal');

  return deal;
};

/**
 * The deal's used lines are what it sold, each at its amount in the deal's currency, as its total
 * counts it; points paid for part of it. A line the deal holds no rate for counts nothing yet.
 */
export const dealPurchase = async (tx: Tx, deal: DealForPoints): Promise<Purchase> => {
  const lines = await tx
    .select({
      productId: dealLines.productId,
      amount: dealLines.baseAmount,
      discount: dealLines.discount,
    })
    .from(dealLines)
    .where(
      and(eq(dealLines.dealId, deal.id), eq(dealLines.used, true), isNotNull(dealLines.baseAmount)),
    );

  const points = pointsPaid(Object.entries(deal.payments));

  return {
    totalAmount: deal.totalAmount,
    paidAmount: Math.max(0, deal.totalAmount - points),
    items: lines.flatMap(({ productId, amount, discount }) =>
      productId && amount !== null ? [{ productId, amount, discounted: discount > 0 }] : [],
    ),
  };
};

/** The POS order with its POS's earning settings; undefined once deleted. */
export const orderOf = async (tx: Tx, orderId: string) => {
  const [order] = await tx
    .select({
      id: posOrders.id,
      number: posOrders.number,
      status: posOrders.status,
      paidAt: posOrders.paidAt,
      userId: posOrders.userId,
      buyerType: posOrders.buyerType,
      buyerId: posOrders.buyerId,
      totalAmount: posOrders.totalAmount,
      paidAmounts: posOrders.paidAmounts,
      paymentTypes: pos.paymentTypes,
      earnCampaignId: pos.earnCampaignId,
      earnTier: pos.earnTier,
    })
    .from(posOrders)
    .innerJoin(pos, eq(pos.id, posOrders.posId))
    .where(eq(posOrders.id, orderId));

  return order;
};

export type OrderForPoints = NonNullable<Awaited<ReturnType<typeof orderOf>>>;

const orderForPoints = async (tx: Tx, orderId: string) => {
  const order = await orderOf(tx, orderId);

  if (!order) throw notFound('POS order');

  return order;
};

/** The payment types of the record's pipeline or POS, in their order; none once it is gone. */
export const paymentTypesOf = async (tx: Tx, target: Target) => {
  const record =
    target.targetType === 'deal'
      ? await dealOf(tx, target.targetId)
      : await orderOf(tx, target.targetId);

  return record?.paymentTypes ?? [];
};

/**
 * A POS sale as loyalty counts it: each line at its list amount, marked when discounted, and what
 * of the total was paid with money. Earning a pushed order and previewing a till's cart both
 * count through here.
 */
export const posPurchase = (
  lines: { productId: string; quantity: number; unitPrice: number; discount: number }[],
  totalAmount: number,
  paidAmounts: { type: string; amount: number }[],
): Purchase => {
  const points = pointsPaid(paidAmounts.map(({ type, amount }) => [type, amount] as const));

  return {
    totalAmount,
    paidAmount: Math.max(0, totalAmount - points),
    items: lines.map((line) => ({
      productId: line.productId,
      amount: Math.round(line.quantity * line.unitPrice),
      discounted: line.discount > 0,
    })),
  };
};

export const orderPurchase = async (tx: Tx, order: OrderForPoints): Promise<Purchase> => {
  const lines = await tx
    .select({
      productId: posOrderLines.productId,
      quantity: posOrderLines.quantity,
      unitPrice: posOrderLines.unitPrice,
      discount: posOrderLines.discount,
    })
    .from(posOrderLines)
    .where(eq(posOrderLines.orderId, order.id));

  return posPurchase(lines, order.totalAmount, order.paidAmounts);
};

const NO_PURCHASE: Purchase = { totalAmount: 0, paidAmount: 0, items: [] };

/**
 * The purchase an automation names: a deal or a POS order of this organisation, or none, which
 * earns only what needs no amount.
 */
export const recordPurchase = async (
  tx: Tx,
  record: { dealId?: string | undefined; orderId?: string | undefined },
) => {
  if (record.dealId) {
    const deal = await dealForPoints(tx, record.dealId);

    return {
      purchase: await dealPurchase(tx, deal),
      target: { targetType: 'deal' as const, targetId: deal.id },
    };
  }

  if (record.orderId) {
    const order = await orderForPoints(tx, record.orderId);

    return {
      purchase: await orderPurchase(tx, order),
      target: { targetType: 'pos_order' as const, targetId: order.id },
    };
  }

  return { purchase: NO_PURCHASE, target: null };
};
