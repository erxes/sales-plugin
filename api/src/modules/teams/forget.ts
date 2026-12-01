import { type AnyColumn, arrayOverlaps, inArray, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos } from '#/db/schema/pos.ts';
import { nextRevision } from '#/modules/pos/client/revision.ts';

/** The array without these ids, in its order. */
const without = (column: AnyColumn, teamIds: string[]) => sql`array(
  select id from unnest(${column}) with ordinality as t(id, n)
  where id <> all(${sql.param(teamIds)}::text[]) order by n
)`;

/**
 * Takes teams out of every record that names them, before they are deleted. POS
 * orders keep theirs: they record where a sale was made.
 */
export const forgetTeams = async (tx: Tx, teamIds: string[]) => {
  const names = (column: AnyColumn) => arrayOverlaps(column, teamIds);

  await tx
    .update(pipelines)
    .set({
      departmentIds: without(pipelines.departmentIds, teamIds),
      branchIds: without(pipelines.branchIds, teamIds),
    })
    .where(or(names(pipelines.departmentIds), names(pipelines.branchIds)));
  await tx
    .update(stages)
    .set({ departmentIds: without(stages.departmentIds, teamIds) })
    .where(names(stages.departmentIds));
  await tx
    .update(deals)
    .set({
      departmentIds: without(deals.departmentIds, teamIds),
      branchIds: without(deals.branchIds, teamIds),
    })
    .where(or(names(deals.departmentIds), names(deals.branchIds)));
  await tx.update(dealLines).set({ branchId: null }).where(inArray(dealLines.branchId, teamIds));
  await tx
    .update(dealLines)
    .set({ departmentId: null })
    .where(inArray(dealLines.departmentId, teamIds));
  // A POS's teams are in its till's config, and its branch and department price its menu.
  await tx
    .update(pos)
    .set({ allowBranchIds: without(pos.allowBranchIds, teamIds), ...nextRevision })
    .where(names(pos.allowBranchIds));
  await tx
    .update(pos)
    .set({ branchId: null, ...nextRevision })
    .where(inArray(pos.branchId, teamIds));
  await tx
    .update(pos)
    .set({ departmentId: null, ...nextRevision })
    .where(inArray(pos.departmentId, teamIds));
};
