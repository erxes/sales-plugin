import { ORPCError } from '@orpc/server';
import { and, eq, ne, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';

// A POS's stock place is core's branch and department pair, taken whole (the accounting lead's
// rules, core's `stock` skill):
// - neither is the empty place, the organisation's only one while no POS that uses stock names a
//   branch or a department, so a single shop sells without them;
// - once one names a place, a POS that uses stock with neither waits for its own and keeps no
//   stock in core until a member gives it one, as core takes no goods back at the empty place then
//   (`EMPTY_STOCK_PLACE`);
// - POSes may share a pair: several tills sell from one place's stock.
// An order saves the pair it moved goods at (`sales_pos_orders.stock_branch_id`), so moving a POS
// moves only its sales from then on.

/** One place in core's stock; both null is the organisation's only place. */
export interface Place {
  branchId: string | null;
  departmentId: string | null;
}

/** Whether the place names a branch or a department. */
const named = (place: Place) => Boolean(place.branchId || place.departmentId);

/** A POS that shows, checks or keeps core's stock. */
const usesStock = or(pos.showRemainder, pos.checkRemainder, pos.saveRemainder);

/**
 * A POS that uses stock and names neither a branch nor a department while another such POS names
 * one: it waits for its own place.
 */
export const waitsForPlace = sql<boolean>`coalesce(${usesStock} and ${pos.branchId} is null and ${pos.departmentId} is null and exists (select 1 from sales_pos named where (named.show_remainder or named.check_remainder or named.save_remainder) and (named.branch_id is not null or named.department_id is not null)), false)`;

/** The place as core's stock reads take it, both sides always: `_` is none. */
export const atPlace = (place: Place) => ({
  branchId: place.branchId ?? '_',
  departmentId: place.departmentId ?? '_',
});

/** The place as a line of a core document takes it: a side core gets only when set. */
export const lineAt = (place: Place) => ({
  ...(place.branchId ? { branchId: place.branchId } : {}),
  ...(place.departmentId ? { departmentId: place.departmentId } : {}),
});

/** Refused: the POS has no place of its own beside POSes that do. */
export const waitingRefusal = (name: string) =>
  new ORPCError('STOCK_PLACE_NEEDED', {
    status: 400,
    message: `Give the POS ${name} a branch or department in its erxes settings: with more than one stock place, each names one`,
    data: { field: 'branchId' },
  });

/** The POS's place now, its name, and whether it waits for a place of its own. */
export const posPlace = async (tx: Tx, posId: string) => {
  const [row] = await tx
    .select({
      name: pos.name,
      branchId: pos.branchId,
      departmentId: pos.departmentId,
      waits: waitsForPlace,
    })
    .from(pos)
    .where(eq(pos.id, posId));

  return row
    ? {
        name: row.name,
        place: { branchId: row.branchId, departmentId: row.departmentId },
        waits: row.waits,
      }
    : undefined;
};

interface StockFields extends Place {
  name: string;
  showRemainder: boolean;
  checkRemainder: boolean;
  saveRemainder: boolean;
}

/**
 * Refuses a POS's place that breaks the rules, before it is saved: `id` is the POS being changed,
 * none for a new one. 400 STOCK_PLACE_NEEDED for the empty place beside named ones, 409
 * STOCK_PLACE_EMPTY while another POS uses stock at the empty place: it names its own first, or
 * core would refuse its returns once this one's place holds goods.
 */
export const assertPlaceAllowed = async (tx: Tx, id: string | null, fields: StockFields) => {
  if (!(fields.showRemainder || fields.checkRemainder || fields.saveRemainder)) return;

  const others = await tx
    .select({ name: pos.name, branchId: pos.branchId, departmentId: pos.departmentId })
    .from(pos)
    .where(and(usesStock, id ? ne(pos.id, id) : undefined))
    .for('update');

  if (!named(fields)) {
    if (others.some(named)) throw waitingRefusal(fields.name);

    return;
  }

  const empty = others.find((other) => !named(other));

  if (empty) {
    throw new ORPCError('STOCK_PLACE_EMPTY', {
      status: 409,
      message: `Give the POS ${empty.name} a branch or department first: with more than one stock place, each names one`,
      data: { name: empty.name },
    });
  }
};
