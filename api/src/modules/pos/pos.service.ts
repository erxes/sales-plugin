import { ORPCError } from '@orpc/server';
import { and, asc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { pos, posOrders, posSlots, productGroups } from '#/db/schema/pos.ts';
import { columnsOf, found } from '#/modules/shared.ts';
import { configChanged } from './client/revision.ts';
import type { GroupInput, SlotInput } from './schemas.ts';

const columns = columnsOf(pos);

export const posFor = async (tx: Tx, id: string) =>
  found('POS')(await tx.select(columns).from(pos).where(eq(pos.id, id)));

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
