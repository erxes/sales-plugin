import { foreignKey, index, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

/**
 * A read-only copy of core's branches and departments (`modules/teams/sync.ts`), so the
 * visibility queries can join them. Core keeps old erxes' ids, so the `departmentIds` and
 * `branchIds` records hold still match.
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

/** Who is in which team, as core has it. User ids are core's, which keep old erxes ids on import. */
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

/**
 * Where an organisation's copy stands: `adoptedAt` once its own teams went to core (cleared when
 * `scripts/import-mongo.ts` brings more), `syncedAt` at the last copy from core.
 */
export const unitSync = table('unit_sync', {
  orgId: text().primaryKey(),
  adoptedAt: timestamp({ withTimezone: true }),
  syncedAt: timestamp({ withTimezone: true }),
});
