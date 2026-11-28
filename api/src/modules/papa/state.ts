import { ORPCError } from '@orpc/server';
import { and, asc, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import type { DeliveryInfo } from '#/db/schema/posPayments.ts';
import type { PapaConfig } from '#/db/schema/posSettings.ts';
import { notFound } from '#/modules/shared.ts';

// A delivery order, its POS's Papa settings and its Papa row, read and written in short
// transactions around the calls to Papa.

export type Delivery = typeof papaDeliveries.$inferSelect;

type Values = Partial<Omit<Delivery, 'id' | 'orgId' | 'orderId' | 'posId' | 'createdAt'>>;

export const deliveryOf = async (tx: Tx, orderId: string) => {
  const [row] = await tx.select().from(papaDeliveries).where(eq(papaDeliveries.orderId, orderId));

  return row;
};

/** The order, its POS's Papa settings and its delivery; refused unless it is a delivery order. */
export const targetOf = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId));

    if (!order) throw notFound('order');

    if (order.type !== 'delivery' || order.status === 'return') {
      throw new ORPCError('BAD_REQUEST', { message: 'Only delivery orders go to Papa' });
    }

    const [till] = await tx
      .select({ deliveryConfig: pos.deliveryConfig, createdBy: pos.createdBy })
      .from(pos)
      .where(eq(pos.id, order.posId));

    const lines = await tx
      .select({ name: posOrderLines.name, quantity: posOrderLines.quantity })
      .from(posOrderLines)
      .where(eq(posOrderLines.orderId, orderId))
      .orderBy(asc(posOrderLines.order));

    return {
      order,
      lines,
      config: till?.deliveryConfig.papa,
      createdBy: till?.createdBy ?? null,
      row: await deliveryOf(tx, orderId),
    };
  });

export type Target = Awaited<ReturnType<typeof targetOf>>;

/** The POS's Papa settings once Papa delivers for it with a pick-up address. */
export const configOf = (config: PapaConfig | undefined) => {
  if (!config?.enabled) {
    throw new ORPCError('BAD_REQUEST', { message: 'Papa does not deliver for this POS' });
  }

  if (!config.addressId) {
    throw new ORPCError('BAD_REQUEST', { message: "Pick the POS's Papa pick-up address first" });
  }

  return { ...config, addressId: config.addressId };
};

/** The order's delivery, sent before; refused when it never went to Papa. */
export const sentOf = (row: Delivery | undefined) => {
  if (!row?.papaOrderId) {
    throw new ORPCError('BAD_REQUEST', { message: 'This order has not been sent to Papa' });
  }

  return { ...row, papaOrderId: row.papaOrderId };
};

/** Writes `values` on the order's delivery, making it when it has none. */
export const saveDelivery = async (
  orgId: string,
  order: { id: string; posId: string },
  values: Values & { status: string },
) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .insert(papaDeliveries)
      .values({ ...values, orgId, orderId: order.id, posId: order.posId })
      .onConflictDoUpdate({ target: [papaDeliveries.orgId, papaDeliveries.orderId], set: values })
      .returning(),
  );

  if (!row) throw new ORPCError('INTERNAL_SERVER_ERROR');

  return row;
};

/** Writes `values` only while the delivery is still `status`; undefined when it moved on. */
export const saveWhile = async (orgId: string, id: string, status: string, values: Values) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .update(papaDeliveries)
      .set(values)
      .where(and(eq(papaDeliveries.id, id), eq(papaDeliveries.status, status)))
      .returning(),
  );

  return row;
};

/**
 * Staff fixed where the order goes while pricing it: the order keeps the new address and pin, so
 * its detail, its deal and a later automatic send agree with what Papa got.
 */
export const keepOrderPin = async (
  orgId: string,
  order: { id: string; deliveryInfo: DeliveryInfo | null },
  to: { address: string; latitude: number; longitude: number },
) => {
  const info = order.deliveryInfo;
  const address = to.address.trim();

  if (
    info?.address === address &&
    info.location?.lat === to.latitude &&
    info.location.lng === to.longitude
  ) {
    return;
  }

  await withOrg(orgId, (tx) =>
    tx
      .update(posOrders)
      .set({
        deliveryInfo: { ...info, address, location: { lat: to.latitude, lng: to.longitude } },
      })
      .where(eq(posOrders.id, order.id)),
  );
};

export const updateDelivery = async (orgId: string, id: string, values: Values) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx.update(papaDeliveries).set(values).where(eq(papaDeliveries.id, id)).returning(),
  );

  if (!row) throw notFound('delivery');

  return row;
};
