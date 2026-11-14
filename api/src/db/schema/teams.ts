import { foreignKey, index, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

/**
 * Core has no departments or branches, so sales keeps its own. Imported ones
 * keep old core's ids, so the `departmentIds` and `branchIds` old records hold
 * still match.
 */
export const TEAM_KINDS = ['department', 'branch'] as const;

export type TeamKind = (typeof TEAM_KINDS)[number];

export const teams = table(
  'teams',
  {
    id: id(),
    orgId: orgId(),
    kind: text({ enum: TEAM_KINDS }).notNull(),
    name: text().notNull(),
    code: text(),
    /** A team of the same kind this one sits under; null at the top. */
    parentId: text(),
    /** A core member: sees the deals of this team and the teams under it. */
    supervisorId: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_teams_org_id_key').on(t.orgId, t.id),
    index('sales_teams_org_kind_idx').on(t.orgId, t.kind, t.parentId),
  ],
);

/** Who is in which team. User ids are core's, which keep old erxes ids on import. */
export const teamMembers = table(
  'team_members',
  {
    orgId: orgId(),
    teamId: text().notNull(),
    userId: text().notNull(),
  },
  (t) => [
    primaryKey({ name: 'sales_team_members_pkey', columns: [t.orgId, t.teamId, t.userId] }),
    index('sales_team_members_org_user_idx').on(t.orgId, t.userId),
    foreignKey({
      columns: [t.orgId, t.teamId],
      foreignColumns: [teams.orgId, teams.id],
      name: 'sales_team_members_team_fk',
    }).onDelete('cascade'),
  ],
);
