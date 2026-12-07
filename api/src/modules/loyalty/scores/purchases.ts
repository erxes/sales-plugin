import { and, eq, isNotNull, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { notFound } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { pointsPaid, walletAmounts } from './pointPayments.ts';
import type { Purchase } from './schemas.ts';

// What a deal or a POS order is to loyalty: a purchase (its amounts and items), its owner, and
// the payments it made with points. Loyalty's own logic reads only what these return.

/**
 * Whose points a deal moves: its customer's in a customer wallet, its company's in a company
 * wallet (`ownerIn`).
 */
export const dealOwners = (deal: { customerId: string | null; companyId: string | null }) => {
  const owners: Owner[] = [];

  if (deal.customerId) owners.push({ ownerType: 'customer', ownerId: deal.customerId });

  if (deal.companyId) owners.push({ ownerType: 'company', ownerId: deal.companyId });

  return owners;
};

/** An order's buyer, a customer or a company, earns its points and pays with theirs. */
export const orderOwners = (order: {
  buyerType: Owner['ownerType'] | null;
  buyerId: string | null;
}): Owner[] =>
  order.buyerType && order.buyerId ? [{ ownerType: order.buyerType, ownerId: order.buyerId }] : [];

/** The record's owner whose points the wallet holds; null when it has none of that type. */
export const ownerIn = (owners: Owner[], wallet: { ownerType: Owner['ownerType'] }) =>
  owners.find((owner) => owner.ownerType === wallet.ownerType) ?? null;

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

/** What the order paid from each wallet. */
export const orderPointPayments = (order: OrderForPoints) =>
  [...walletAmounts(order.paidAmounts.map(({ type, amount }) => [type, amount] as const))].map(
    ([walletId, amount]) => ({ walletId, amount }),
  );
