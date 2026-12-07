import { ORPCError } from '@orpc/server';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { pos, posOrderIds, posOrders, posSlots, productGroups } from '#/db/schema/pos.ts';
import { columnsOf, found } from '#/modules/shared.ts';
import { configChanged } from './client/revision.ts';
import type { GroupInput, SlotInput } from './schemas.ts';

const columns = columnsOf(pos);

export const posFor = async (tx: Tx, id: string) =>
  found('POS')(await tx.select(columns).from(pos).where(eq(pos.id, id)));

/** One change of a till's order at a time (a push, a payment): the next reads what the last saved. */
export const lockOrder = (tx: Tx, posId: string, clientId: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`sales.pos_order:${posId}:${clientId}`}, 0))`,
  );

/**
 * The id the till's order has in sales, or the one it will take once pushed, given now and kept
 * (`posOrderIds`); a paid order refuses. Call it under `lockOrder`.
 */
export const tillOrderId = async (
  tx: Tx,
  ref: { orgId: string; posId: string },
  clientId: string,
) => {
  const [order] = await tx
    .select({ id: posOrders.id, paidAt: posOrders.paidAt })
    .from(posOrders)
    .where(and(eq(posOrders.posId, ref.posId), eq(posOrders.clientId, clientId)));

  if (order?.paidAt) {
    throw new ORPCError('CONFLICT', { message: 'The order is paid: its payments stand as pushed' });
  }

  if (order) return order.id;

  await tx
    .insert(posOrderIds)
    .values({ ...ref, clientId })
    .onConflictDoNothing();

  const [given] = await tx
    .select({ id: posOrderIds.id })
    .from(posOrderIds)
    .where(and(eq(posOrderIds.posId, ref.posId), eq(posOrderIds.clientId, clientId)));

  return found('POS order id')(given ? [given] : []).id;
};

/** The id given to the till's order before its push, now taken by the order; none: a new one. */
export const takeTillOrderId = async (tx: Tx, posId: string, clientId: string) => {
  const [given] = await tx
    .delete(posOrderIds)
    .where(and(eq(posOrderIds.posId, posId), eq(posOrderIds.clientId, clientId)))
    .returning({ id: posOrderIds.id });

  return given?.id;
};

/** The id sales keeps for the order the POS's till pushed as `clientId`; none before its push. */
export const pushedOrderId = async (tx: Tx, posId: string, clientId: string | null | undefined) => {
  if (!clientId) return undefined;

  const [order] = await tx
    .select({ id: posOrders.id })
    .from(posOrders)
    .where(and(eq(posOrders.posId, posId), eq(posOrders.clientId, clientId)));

  return order?.id;
};

/**
 * The id a saved row keeps: its own when it is one of the POS's rows, else a
 * new one. Nothing points at groups or tables by id, so a save rewrites them.
 */
const idsOf = async (
  tx: Tx,
  target: typeof productGroups | typeof posSlots,
  posId: string,
  rows: { id?: string }[],
) => {
  const existing = await tx
    .delete(target)
    .where(eq(target.posId, posId))
    .returning({ id: target.id });

  const own = new Set(existing.map((row) => row.id));

  return rows.map((row) => (row.id && own.has(row.id) ? row.id : undefined));
};

export const saveGroups = async (
  tx: Tx,
  orgId: string,
  posId: string,
  groups: z.infer<typeof GroupInput>[],
) => {
  const ids = await idsOf(tx, productGroups, posId, groups);

  if (groups.length) {
    await tx
      .insert(productGroups)
      .values(groups.map((group, order) => ({ ...group, id: ids[order], order, orgId, posId })));
  }

  await configChanged(tx, eq(pos.id, posId));

  return tx
    .select(columnsOf(productGroups))
    .from(productGroups)
    .where(eq(productGroups.posId, posId))
    .orderBy(asc(productGroups.order));
};

export const saveSlots = async (
  tx: Tx,
  orgId: string,
  posId: string,
  slots: z.infer<typeof SlotInput>[],
) => {
  if (new Set(slots.map((slot) => slot.code)).size < slots.length) {
    throw new ORPCError('BAD_REQUEST', { message: 'Two tables have the same code' });
  }

  const ids = await idsOf(tx, posSlots, posId, slots);

  if (slots.length) {
    await tx
      .insert(posSlots)
      .values(slots.map((slot, index) => ({ ...slot, id: ids[index], orgId, posId })));
  }

  await configChanged(tx, eq(pos.id, posId));

  return tx
    .select(columnsOf(posSlots))
    .from(posSlots)
    .where(eq(posSlots.posId, posId))
    .orderBy(asc(posSlots.code));
};
