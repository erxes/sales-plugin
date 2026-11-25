import { asc, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { actingMember } from '#/modules/deals/acting.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { insertDeal } from '#/modules/deals/create.ts';
import { lineValues } from '#/modules/deals/lines.service.ts';
import { CreateDeal, LineInput } from '#/modules/deals/schemas.ts';
import { stageFor } from '#/modules/pipelines/visibility.ts';
import type { PosRef } from './config.ts';

// A POS order can become two deals, each once, after the push that makes it due commits:
// - the sale: a paid order, when the POS's `cardsConfig` names a stage (`dealId`);
// - the delivery: a delivery order once done, when its `deliveryConfig` names one (`deliveryDealId`).
// The deal records the order as sold: its lines at the order's prices, its buyer, its branch.
// The order has its own eBarimt receipt, Erkhet document and points, so the deal adds none.

type Order = typeof posOrders.$inferSelect;

type Settings = Pick<typeof pos.$inferSelect, 'cardsConfig' | 'deliveryConfig' | 'createdBy'>;

const KINDS = {
  sale: {
    column: 'dealId',
    due: (order: Order, settings: Settings) =>
      Boolean(order.paidAt && order.status !== 'return' && settings.cardsConfig.stageId),
  },
  delivery: {
    column: 'deliveryDealId',
    due: (order: Order, settings: Settings) =>
      Boolean(
        order.type === 'delivery' &&
        (order.status === 'done' || order.status === 'complete') &&
        settings.deliveryConfig.stageId,
      ),
  },
} as const;

type Kind = keyof typeof KINDS;

const contactOf = (order: Order) =>
  order.buyerType === 'customer'
    ? { customerId: order.buyerId }
    : order.buyerType === 'company'
      ? { companyId: order.buyerId }
      : {};

/** The order's payments the deal's pipeline takes by hand: cash, and its own types. */
const paymentsOf = (order: Order, types: { type: string; online?: boolean | null }[]) => {
  const taken = new Set(types.filter((type) => !type.online).map((type) => type.type));
  const payments: Record<string, number> = { cash: order.cashAmount };

  for (const paid of order.paidAmounts) {
    if (taken.has(paid.type)) payments[paid.type] = (payments[paid.type] ?? 0) + paid.amount;
  }

  return payments;
};

/** The deal's fields for this kind, from the order and its POS's settings. */
const dealFields = (kind: Kind, order: Order, settings: Settings) => {
  const shared = {
    startDate: order.createdAt,
    closeDate: order.dueAt,
    branchIds: order.branchId ? [order.branchId] : [],
    departmentIds: order.departmentId ? [order.departmentId] : [],
    ...contactOf(order),
  };

  if (kind === 'sale') {
    const { stageId, assignedUserIds } = settings.cardsConfig;

    return {
      ...shared,
      name: `POS order ${order.number}`,
      description: order.description ?? '',
      stageId,
      assignedUserIds,
    };
  }

  const { stageId, assignedUserIds, locationFieldId } = settings.deliveryConfig;
  const info = order.deliveryInfo ?? {};
  const { location } = info;

  return {
    ...shared,
    name: `Delivery ${order.number}`,
    description: [order.description, info.address, info.phone, info.description]
      .filter(Boolean)
      .join('\n'),
    stageId,
    assignedUserIds,
    properties:
      locationFieldId && location ? { [locationFieldId]: `${location.lat},${location.lng}` } : {},
  };
};

/** The order and its POS's settings, or null when the deal is made or not due. */
const dueOrder = async (tx: Tx, orderId: string, kind: Kind, lock: boolean) => {
  const query = tx.select().from(posOrders).where(eq(posOrders.id, orderId));
  const [order] = lock ? await query.for('update') : await query;

  if (!order || order[KINDS[kind].column]) return null;

  const [settings] = await tx
    .select({
      cardsConfig: pos.cardsConfig,
      deliveryConfig: pos.deliveryConfig,
      createdBy: pos.createdBy,
    })
    .from(pos)
    .where(eq(pos.id, order.posId));

  return settings && KINDS[kind].due(order, settings) ? { order, settings } : null;
};

/** Makes the order's deal of this kind, unless it is made already or not due. */
const makeDeal = async (ref: PosRef, orderId: string, kind: Kind) => {
  const due = await withOrg(ref.orgId, async (tx) => {
    const found = await dueOrder(tx, orderId, kind, false);

    if (!found) return null;

    const lines = await tx
      .select()
      .from(posOrderLines)
      .where(eq(posOrderLines.orderId, orderId))
      .orderBy(asc(posOrderLines.order));

    return { ...found, lines };
  });

  if (!due) return;

  // Core's products, looked up before the transaction: a line whose product is gone keeps its name.
  const products = await lookupProducts(ref.orgId, [
    ...new Set(due.lines.map((line) => line.productId)),
  ]);

  const lines = due.lines.map((line) =>
    lineValues(
      LineInput.parse({
        productId: products.has(line.productId) ? line.productId : null,
        name: line.name,
        quantity: line.quantity,
        currency: due.order.currency,
        unitPrice: line.unitPrice,
        manualDiscount: line.discount,
      }),
      products.get(line.productId),
      due.order.currency,
    ),
  );

  await withOrg(ref.orgId, async (tx) => {
    // Another push may have made it meanwhile.
    const found = await dueOrder(tx, orderId, kind, true);

    if (!found) return;

    const { order, settings } = found;

    const member = actingMember({
      orgId: ref.orgId,
      userId: order.userId ?? settings.createdBy,
      role: 'pos',
    });

    const fields = dealFields(kind, order, settings);
    const { pipeline } = await stageFor(tx, member, fields.stageId ?? '');

    const input = CreateDeal.omit({ lines: true }).parse({
      ...fields,
      payments: kind === 'sale' ? paymentsOf(order, pipeline.paymentTypes) : {},
    });

    const deal = await insertDeal(tx, member, input, lines, order.currency);

    const watcherIds = kind === 'delivery' ? (settings.deliveryConfig.watcherIds ?? []) : [];

    if (watcherIds.length) {
      await tx
        .update(deals)
        .set({ watcherIds: [...new Set([member.userId, ...watcherIds])] })
        .where(eq(deals.id, deal.id));
    }

    await tx
      .update(posOrders)
      .set({ [KINDS[kind].column]: deal.id })
      .where(eq(posOrders.id, orderId));
  });
};

/**
 * Makes the deals a pushed order is due, once its push committed. A deal that can't be made (a
 * stage gone, a payment its pipeline refuses) is logged and never holds back the order.
 */
export const makeOrderDealsQuietly = (ref: PosRef, orderId: string) =>
  Promise.all(
    (['sale', 'delivery'] as const).map((kind) =>
      makeDeal(ref, orderId, kind).catch((error: unknown) => {
        logger.error(
          { err: error, orgId: ref.orgId, posId: ref.posId, orderId, kind },
          'POS order deal not made',
        );
      }),
    ),
  );
