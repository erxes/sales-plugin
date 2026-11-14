import { ORPCError } from '@orpc/server';
import { asc, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { TEAM_KINDS, type TeamKind, teamMembers, teams } from '#/db/schema/teams.ts';
import { reads, writes } from '#/orpc.ts';
import { columnsOf, found, Id, Ids, Name, Removed } from '#/modules/shared.ts';
import { forgetTeam } from './forget.ts';
import { assertTeams, subteams } from './teams.service.ts';

const columns = {
  ...columnsOf(teams),
  memberIds: sql<string[]>`coalesce((
    select array_agg(${teamMembers.userId} order by ${teamMembers.userId})
    from ${teamMembers} where ${teamMembers.teamId} = ${teams.id}
  ), '{}')`.as('member_ids'),
};

const Team = createSelectSchema(teams)
  .omit({ orgId: true })
  .extend({ memberIds: z.array(z.string()) });

const one = found('team');
const manage = permission('team.manage');

const teamFields = {
  name: Name,
  code: z.string().trim().min(1).max(50).nullish(),
  /** A team of the same kind; the new team sits under it. */
  parentId: Id.nullish(),
  /** A core member who sees the deals of this team and those under it. */
  supervisorId: Id.nullish(),
};

const replaceMembers = async (tx: Tx, orgId: string, teamId: string, userIds: string[]) => {
  await tx.delete(teamMembers).where(eq(teamMembers.teamId, teamId));

  if (userIds.length) {
    await tx
      .insert(teamMembers)
      .values([...new Set(userIds)].map((userId) => ({ orgId, teamId, userId })));
  }
};

const byId = (tx: Tx, id: string) =>
  tx.select(columns).from(teams).where(eq(teams.id, id)).then(one);

/** A parent of the same kind, and never the team itself or one under it. */
const assertParent = async (tx: Tx, kind: TeamKind, parentId: string, teamId?: string) => {
  await assertTeams(tx, kind, [parentId]);

  if (!teamId) return;

  const below = await tx.execute<{ id: string }>(sql`select id from ${subteams([teamId])} t`);

  if (below.rows.some((row) => row.id === parentId)) {
    throw new ORPCError('BAD_REQUEST', { message: 'A team cannot sit under itself' });
  }
};

/** Every department or branch, with who is in it. Any member may read them, as pickers need. */
const list = reads()
  .input(z.object({ kind: z.enum(TEAM_KINDS).optional() }))
  .output(z.array(Team))
  .handler(({ input, context: { tx } }) =>
    tx
      .select(columns)
      .from(teams)
      .where(input.kind ? eq(teams.kind, input.kind) : undefined)
      .orderBy(asc(teams.name)),
  );

const create = writes(manage)
  .input(z.object({ kind: z.enum(TEAM_KINDS), ...teamFields, memberIds: Ids.default([]) }))
  .output(Team)
  .handler(async ({ input: { memberIds, ...fields }, context: { tx, member } }) => {
    if (fields.parentId) await assertParent(tx, fields.kind, fields.parentId);

    const team = one(
      await tx
        .insert(teams)
        .values({ ...fields, orgId: member.orgId })
        .returning({ id: teams.id }),
    );

    await replaceMembers(tx, member.orgId, team.id, memberIds);

    return byId(tx, team.id);
  });

/** Only the fields sent change; `memberIds` replaces who is in the team. */
const update = writes(manage)
  .input(z.object(teamFields).partial().extend({ id: Id, memberIds: Ids.optional() }))
  .output(Team)
  .handler(async ({ input: { id, memberIds, ...fields }, context: { tx, member } }) => {
    const team = await byId(tx, id);

    if (fields.parentId) await assertParent(tx, team.kind, fields.parentId, id);

    if (Object.keys(fields).length) await tx.update(teams).set(fields).where(eq(teams.id, id));

    if (memberIds) await replaceMembers(tx, member.orgId, id, memberIds);

    return byId(tx, id);
  });

/** The teams under it move up to its parent; records that named it drop it. */
const remove = writes(manage)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    const team = await byId(tx, input.id);

    await tx.update(teams).set({ parentId: team.parentId }).where(eq(teams.parentId, team.id));
    await forgetTeam(tx, team.id);
    await tx.delete(teams).where(eq(teams.id, team.id));

    return { id: team.id };
  });

export const teamProcedures = { list, create, update, remove };
