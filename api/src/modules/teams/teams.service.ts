import { ORPCError } from '@orpc/server';
import { type AnyColumn, and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { teamMembers, teams, type TeamKind } from '#/db/schema/teams.ts';

// Teams form trees: a department under a department, a branch under a branch.
// Row-level security keeps every query here inside one organisation.

/** The teams these ids name and every team under them, as a subquery of ids. */
export const subteams = (ids: string[]) => sql`(
  with recursive tree as (
    select id from sales_teams where id in ${ids}
    union
    select child.id from sales_teams child join tree on child.parent_id = tree.id
  )
  select id from tree
)`;

/** The teams the member supervises and every team under them, as a subquery of ids. */
const supervised = (userId: string) => sql`(
  with recursive tree as (
    select id from sales_teams where supervisor_id = ${userId}
    union
    select child.id from sales_teams child join tree on child.parent_id = tree.id
  )
  select id from tree
)`;

/** The teams the member is in, as a subquery of ids. */
const joined = (userId: string) =>
  sql`(select ${teamMembers.teamId} from ${teamMembers} where ${teamMembers.userId} = ${userId})`;

type Operand = AnyColumn | SQL;

/** Whether a team-id array column names a team the member is in or supervises (or one above). */
export const inTeams = (userId: string, column: Operand) =>
  sql`(${column} && array${joined(userId)} or ${column} && array${supervised(userId)})`;

/**
 * Deals created by or assigned to members of the pipeline's departments, for
 * those who supervise one of them (or a department above it) and, when
 * `teamDeals` holds, for members of the same department. Join `deals` and
 * `pipelines` to use it.
 */
export const colleaguesDeal = (
  userId: string,
  pipelineDepartments: Operand,
  creator: Operand,
  assignees: Operand,
  teamDeals: Operand,
) => sql`exists (
  select 1 from ${teamMembers} colleague
  where colleague.team_id = any(${pipelineDepartments})
    and (colleague.user_id = ${creator} or colleague.user_id = any(${assignees}))
    and (
      colleague.team_id in ${supervised(userId)}
      or (${teamDeals} and colleague.team_id in ${joined(userId)})
    )
)`;

type TeamRefs = {
  departmentIds?: string[];
  branchIds?: string[];
  departmentId?: string | null;
  branchId?: string | null;
};

/** Refuses a record whose department and branch ids aren't departments and branches. */
export const assertTeamRefs = async (tx: Tx, ...records: TeamRefs[]) => {
  await assertTeams(
    tx,
    'department',
    records.flatMap((record) => [...(record.departmentIds ?? []), record.departmentId]),
  );
  await assertTeams(
    tx,
    'branch',
    records.flatMap((record) => [...(record.branchIds ?? []), record.branchId]),
  );
};

/** Refuses ids that aren't teams of this kind; empty and null ids pass. */
export const assertTeams = async (tx: Tx, kind: TeamKind, ids: (string | null | undefined)[]) => {
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string'))];

  if (!wanted.length) return;

  const rows = await tx
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.kind, kind), inArray(teams.id, wanted)));

  if (rows.length !== wanted.length) {
    throw new ORPCError('BAD_REQUEST', { message: `No such ${kind}` });
  }
};
