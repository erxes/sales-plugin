import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import { CursorPage, Id } from '#/modules/shared.ts';
import { PAPA_ENDED } from './api.ts';
import { buyerFee } from './fees.ts';
import { DELIVERED, LIVE } from './mapping.ts';

// Every delivery sent to Papa, one row each, newest first: the history staff look back on.

/** Which deliveries: all, still with Papa, delivered, or ended without delivering. */
const DELIVERY_GROUPS = ['all', 'live', 'delivered', 'ended'] as const;

const STATUSES: Record<(typeof DELIVERY_GROUPS)[number], string[] | null> = {
  all: null,
  live: LIVE.filter((status) => !DELIVERED.includes(status)),
  delivered: DELIVERED,
  ended: PAPA_ENDED,
};

export const ListInput = z.object({
  posId: Id.optional(),
  group: z.enum(DELIVERY_GROUPS).default('all'),
  cursor: Id.optional(),
  limit: z.int().min(1).max(100).default(50),
});

const Row = z.object({
  id: z.string(),
  orderId: z.string(),
  orderNumber: z.string(),
  orderPaidAt: z.date().nullable(),
  orderTotal: z.number(),
  buyerFee: z.coerce.number(),
  status: z.string(),
  code: z.string().nullable(),
  toAddress: z.string().nullable(),
  receiverName: z.string().nullable(),
  receiverPhone: z.string().nullable(),
  driverName: z.string().nullable(),
  driverPhone: z.string().nullable(),
  price: z.number().nullable(),
  isPaid: z.boolean(),
  sentAt: z.date().nullable(),
  deliveredAt: z.date().nullable(),
  closedAt: z.date().nullable(),
  cancelReason: z.string().nullable(),
});

export const DeliveryPage = CursorPage(Row);

export const deliveryList = async (tx: Tx, input: z.output<typeof ListInput>) => {
  const statuses = STATUSES[input.group];

  const after = input.cursor
    ? sql`(${papaDeliveries.sentAt}, ${papaDeliveries.id}) < (select sent_at, id from ${papaDeliveries} where id = ${input.cursor})`
    : undefined;

  const rows = await tx
    .select({
      id: papaDeliveries.id,
      orderId: papaDeliveries.orderId,
      orderNumber: posOrders.number,
      orderPaidAt: posOrders.paidAt,
      orderTotal: posOrders.totalAmount,
      buyerFee,
      status: papaDeliveries.status,
      code: papaDeliveries.code,
      toAddress: papaDeliveries.toAddress,
      receiverName: papaDeliveries.receiverName,
      receiverPhone: papaDeliveries.receiverPhone,
      driverName: papaDeliveries.driverName,
      driverPhone: papaDeliveries.driverPhone,
      price: papaDeliveries.price,
      isPaid: papaDeliveries.isPaid,
      sentAt: papaDeliveries.sentAt,
      deliveredAt: papaDeliveries.deliveredAt,
      closedAt: papaDeliveries.closedAt,
      cancelReason: papaDeliveries.cancelReason,
    })
    .from(papaDeliveries)
    .innerJoin(posOrders, eq(posOrders.id, papaDeliveries.orderId))
    .innerJoin(pos, eq(pos.id, papaDeliveries.posId))
    .where(
      and(
        isNotNull(papaDeliveries.sentAt),
        input.posId ? eq(papaDeliveries.posId, input.posId) : undefined,
        statuses ? inArray(papaDeliveries.status, statuses) : undefined,
        after,
      ),
    )
    .orderBy(desc(papaDeliveries.sentAt), desc(papaDeliveries.id))
    .limit(input.limit + 1);

  const items = z.array(Row).parse(rows).slice(0, input.limit);

  return { items, nextCursor: rows.length > input.limit ? (items.at(-1)?.id ?? null) : null };
};
