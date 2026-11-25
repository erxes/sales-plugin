import { asc, eq, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { TEAM_KINDS, teamMembers, teams } from '#/db/schema/teams.ts';
import { ALL_PERMISSIONS, permission } from '#/core.ts';
import { reads } from '#/orpc.ts';
import { columnsOf } from '#/modules/shared.ts';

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

/**
 * Every department or branch, with who is in it: sales' copy of core's (`sync.ts`), which
 * admins change at `/settings/structure`. Any member with a sales permission may read them, as
 * pickers across sales need.
 */
const list = reads(permission('deal.view'), ...ALL_PERMISSIONS)
  .route({ summary: 'List departments or branches by name, each with its member ids' })
  .input(z.object({ kind: z.enum(TEAM_KINDS).optional() }))
  .output(z.array(Team))
  .handler(({ input, context: { tx } }) =>
    tx
      .select(columns)
      .from(teams)
      .where(input.kind ? eq(teams.kind, input.kind) : undefined)
      .orderBy(asc(teams.name)),
  );

export const teamProcedures = { list };
