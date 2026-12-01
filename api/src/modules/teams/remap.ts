import { type AnyColumn, arrayOverlaps, eq, inArray, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { erkhetStageConfigs } from '#/db/schema/erkhet.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { stagePlaces } from '#/db/schema/places.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import { nextRevision } from '#/modules/pos/client/revision.ts';

/** Old team id → the core unit it became. */
type Moves = Map<string, string>;

interface TeamRef {
  branchId: string | null;
  departmentId: string | null;
}

/** An id array with each old id swapped for its new one, in order, each id once. */
const swapped = (column: AnyColumn, moves: string) => sql`array(
  select coalesce(${moves}::jsonb ->> old, old)
  from unnest(${column}) with ordinality as t(old, n)
  group by 1 order by min(n)
)`;

/** A team id swapped for its new one. */
const swappedOne = (column: AnyColumn, moves: string) =>
  sql`coalesce(${moves}::jsonb ->> ${column}, ${column})`;

const ref = (moves: Moves, id: string | null) => (id ? (moves.get(id) ?? id) : null);

const moveRef = <T extends TeamRef>(moves: Moves, rule: T): T => ({
  ...rule,
  branchId: ref(moves, rule.branchId),
  departmentId: ref(moves, rule.departmentId),
});

/** Product places and Erkhet's move rules name teams inside their JSON. */
const swapRules = async (tx: Tx, moves: Moves) => {
  const placeRows = await tx.select().from(stagePlaces);
  const erkhetRows = await tx.select().from(erkhetStageConfigs);

  const places = placeRows.flatMap((row) => {
    const next = {
      places: row.places.map((rule) => moveRef(moves, rule)),
      print: row.print && {
        ...row.print,
        groups: row.print.groups.map((group) => moveRef(moves, group)),
      },
    };

    return JSON.stringify(next) === JSON.stringify({ places: row.places, print: row.print })
      ? []
      : [tx.update(stagePlaces).set(next).where(eq(stagePlaces.id, row.id))];
  });

  const erkhet = erkhetRows.flatMap((row) => {
    const moveRules = row.moveRules.map((rule) => moveRef(moves, rule));

    return JSON.stringify(moveRules) === JSON.stringify(row.moveRules)
      ? []
      : [tx.update(erkhetStageConfigs).set({ moveRules }).where(eq(erkhetStageConfigs.id, row.id))];
  });

  // One connection runs them in turn.
  await Promise.all([...places, ...erkhet]);
};

/**
 * Points every record that names a team at the core unit it merged into, when core kept another
 * id (`units.import` answers where each went). POS orders follow too: they keep their branch.
 */
export const remapTeams = async (tx: Tx, moves: Moves) => {
  if (!moves.size) return;

  const moved = [...moves.keys()];
  const json = JSON.stringify(Object.fromEntries(moves));

  const many = (column: AnyColumn) => swapped(column, json);
  const one = (column: AnyColumn) => swappedOne(column, json);

  const either = (a: AnyColumn, b: AnyColumn) =>
    or(arrayOverlaps(a, moved), arrayOverlaps(b, moved));

  const eitherOne = (a: AnyColumn, b: AnyColumn) => or(inArray(a, moved), inArray(b, moved));

  await tx
    .update(pipelines)
    .set({ departmentIds: many(pipelines.departmentIds), branchIds: many(pipelines.branchIds) })
    .where(either(pipelines.departmentIds, pipelines.branchIds));
  await tx
    .update(stages)
    .set({ departmentIds: many(stages.departmentIds) })
    .where(arrayOverlaps(stages.departmentIds, moved));
  await tx
    .update(deals)
    .set({ departmentIds: many(deals.departmentIds), branchIds: many(deals.branchIds) })
    .where(either(deals.departmentIds, deals.branchIds));
  await tx
    .update(dealLines)
    .set({ branchId: one(dealLines.branchId), departmentId: one(dealLines.departmentId) })
    .where(eitherOne(dealLines.branchId, dealLines.departmentId));
  await tx
    .update(pos)
    .set({
      allowBranchIds: many(pos.allowBranchIds),
      branchId: one(pos.branchId),
      departmentId: one(pos.departmentId),
      // Its till's config names them.
      ...nextRevision,
    })
    .where(or(arrayOverlaps(pos.allowBranchIds, moved), eitherOne(pos.branchId, pos.departmentId)));
  await tx
    .update(posOrders)
    .set({ branchId: one(posOrders.branchId), departmentId: one(posOrders.departmentId) })
    .where(eitherOne(posOrders.branchId, posOrders.departmentId));
  await swapRules(tx, moves);
};
