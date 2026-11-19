import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { type PaymentType, pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { notFound } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import type { Purchase } from './schemas.ts';

// What a deal or a POS order is to loyalty: a purchase (its amounts and items), its owner, and
// the payments it made with points. Loyalty's own logic reads only what these return.

/** Payment types that pay with points, each with its score campaign. */
export const pointTypes = (paymentTypes: PaymentType[]) =>
  new Map(
    paymentTypes.flatMap(({ type, scoreCampaignId }) =>
      scoreCampaignId ? [[type, scoreCampaignId] as const] : [],
    ),
  );

/** A deal's customer earns its points and pays with theirs. */
export const dealOwner = (deal: { customerId: string | null }): Owner | null =>
  deal.customerId ? { ownerType: 'customer', ownerId: deal.customerId } : null;

export const orderOwner = (order: {
  buyerType: Owner['ownerType'] | null;
  buyerId: string | null;
}): Owner | null =>
  order.buyerType && order.buyerId ? { ownerType: order.buyerType, ownerId: order.buyerId } : null;

const paidWithPoints = (types: Map<string, string>, payments: [string, number][]) =>
  payments.filter(([type]) => types.has(type)).reduce((sum, [, amount]) => sum + amount, 0);

/** The deal with its pipeline's payment types and where it stands. */
export const dealForPoints = async (tx: Tx, dealId: string) => {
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

  if (!deal) throw notFound('deal');

  return deal;
};

export type DealForPoints = Awaited<ReturnType<typeof dealForPoints>>;

/** The deal's used lines are what it sold; points paid for part of it. */
export const dealPurchase = async (tx: Tx, deal: DealForPoints): Promise<Purchase> => {
  const lines = await tx
    .select({
      productId: dealLines.productId,
      amount: dealLines.amount,
      discount: dealLines.discount,
    })
    .from(dealLines)
    .where(and(eq(dealLines.dealId, deal.id), eq(dealLines.used, true)));

  const points = paidWithPoints(pointTypes(deal.paymentTypes), Object.entries(deal.payments));

  return {
    totalAmount: deal.totalAmount,
    paidAmount: Math.max(0, deal.totalAmount - points),
    items: lines.flatMap(({ productId, amount, discount }) =>
      productId ? [{ productId, amount, discounted: discount > 0 }] : [],
    ),
  };
};

export const orderForPoints = async (tx: Tx, orderId: string) => {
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

  if (!order) throw notFound('POS order');

  return order;
};

export type OrderForPoints = Awaited<ReturnType<typeof orderForPoints>>;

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

  const points = paidWithPoints(
    pointTypes(order.paymentTypes),
    order.paidAmounts.map(({ type, amount }) => [type, amount]),
  );

  return {
    totalAmount: order.totalAmount,
    paidAmount: Math.max(0, order.totalAmount - points),
    items: lines.map((line) => ({
      productId: line.productId,
      amount: Math.round(line.quantity * line.unitPrice),
      discounted: line.discount > 0,
    })),
  };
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

/** What each point payment type of the order took, every type listed (none: zero). */
export const orderPointPayments = (order: OrderForPoints) =>
  [...pointTypes(order.paymentTypes)].map(([type, campaignId]) => ({
    campaignId,
    amount: order.paidAmounts
      .filter((paid) => paid.type === type)
      .reduce((sum, paid) => sum + paid.amount, 0),
  }));
