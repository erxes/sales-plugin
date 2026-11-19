import { z } from 'zod';
import type { TeamKind, teams } from '#/db/schema/teams.ts';
import {
  type Context,
  type Converted,
  firstTime,
  Id,
  Ids,
  invalid,
  mapOne,
  Text,
  When,
} from './common.ts';

/**
 * Old branches and departments → sales' read-only copy of core's units (`sales_teams`), under
 * the ids core keeps (through the id map), so the copy matches before core's first sync.
 */

const LegacyUnit = z.object({
  id: Id,
  title: Text,
  code: Text,
  parentId: Text,
  supervisorId: Text,
  status: Text,
  userIds: Ids,
  createdAt: When,
  updatedAt: When,
});

export const convertTeam = (
  doc: unknown,
  kind: TeamKind,
  context: Context,
): Converted<typeof teams.$inferInsert> => {
  const parsed = LegacyUnit.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const unit = parsed.data;

  if (unit.status === 'deleted') return { skip: 'deleted in old erxes' };

  return {
    row: {
      id: context.mapId('unit', unit.id),
      orgId: context.orgId,
      kind,
      name: unit.title ?? unit.code ?? 'Untitled',
      code: unit.code,
      parentId: mapOne(context, 'unit', unit.parentId),
      supervisorId: mapOne(context, 'user', unit.supervisorId),
      createdAt: firstTime(unit.id, unit.createdAt),
      updatedAt: firstTime(unit.id, unit.updatedAt, unit.createdAt),
    },
  };
};

const LegacyUser = z.object({ id: Id, branchIds: Ids, departmentIds: Ids });

/** Team ids a user is in: their own `branchIds` and `departmentIds`. */
export const teamsOfUser = (doc: unknown) => {
  const parsed = LegacyUser.safeParse(doc);

  return parsed.success
    ? { userId: parsed.data.id, teamIds: [...parsed.data.branchIds, ...parsed.data.departmentIds] }
    : null;
};

/** Member ids a unit lists itself (`userIds`). */
export const membersOfUnit = (doc: unknown) => {
  const parsed = LegacyUnit.safeParse(doc);

  return parsed.success ? { teamId: parsed.data.id, userIds: parsed.data.userIds } : null;
};
