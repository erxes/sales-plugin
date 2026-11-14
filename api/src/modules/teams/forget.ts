import { type AnyColumn, eq, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos } from '#/db/schema/pos.ts';

const without = (column: AnyColumn, teamId: string) => sql`array_remove(${column}, ${teamId})`;

const names = (column: AnyColumn, teamId: string) => sql`${teamId} = any(${column})`;

/**
 * Takes a team out of every record that names it, before it is deleted. POS
 * orders keep theirs: they record where a sale was made.
 */
export const forgetTeam = async (tx: Tx, teamId: string) => {
  await tx
    .update(pipelines)
    .set({
      departmentIds: without(pipelines.departmentIds, teamId),
      branchIds: without(pipelines.branchIds, teamId),
    })
    .where(or(names(pipelines.departmentIds, teamId), names(pipelines.branchIds, teamId)));
  await tx
    .update(stages)
    .set({ departmentIds: without(stages.departmentIds, teamId) })
    .where(names(stages.departmentIds, teamId));
  await tx
    .update(deals)
    .set({
      departmentIds: without(deals.departmentIds, teamId),
      branchIds: without(deals.branchIds, teamId),
    })
    .where(or(names(deals.departmentIds, teamId), names(deals.branchIds, teamId)));
  await tx.update(dealLines).set({ branchId: null }).where(eq(dealLines.branchId, teamId));
  await tx.update(dealLines).set({ departmentId: null }).where(eq(dealLines.departmentId, teamId));
  await tx
    .update(pos)
    .set({ allowBranchIds: without(pos.allowBranchIds, teamId) })
    .where(names(pos.allowBranchIds, teamId));
  await tx.update(pos).set({ branchId: null }).where(eq(pos.branchId, teamId));
  await tx.update(pos).set({ departmentId: null }).where(eq(pos.departmentId, teamId));
};
