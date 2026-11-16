import type { Unit } from '@erxes/core-contract';
import { inArray, notInArray, sql } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { teamMembers, teams, unitSync } from '#/db/schema/teams.ts';
import { logger } from '#/logger.ts';
import { forgetTeams } from './forget.ts';
import { remapTeams } from './remap.ts';

// Branches and departments are core's. Sales keeps a read-only copy in `sales_teams` and
// `sales_team_members`, so its visibility queries join them as before. Each organisation's own
// teams (made in sales, or imported from old erxes) go to core once, before the first copy
// replaces them; then every `core.unit.*` event, the install job and a nightly job copy core's.

/** One organisation's copy changes in one transaction at a time; the import script takes it too. */
const lock = (tx: Tx, orgId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`sales.units:${orgId}`}, 0))`);

const adoptedAt = async (tx: Tx) => {
  const [row] = await tx.select({ adoptedAt: unitSync.adoptedAt }).from(unitSync);

  return row?.adoptedAt ?? null;
};

const markAdopted = (tx: Tx, orgId: string) =>
  tx
    .insert(unitSync)
    .values({ orgId, adoptedAt: new Date() })
    .onConflictDoUpdate({ target: unitSync.orgId, set: { adoptedAt: new Date() } });

/** The organisation's teams with their members, in any order: core places parents first. */
const ownTeams = (tx: Tx) =>
  tx
    .select({
      id: teams.id,
      kind: teams.kind,
      name: teams.name,
      code: teams.code,
      parentId: teams.parentId,
      supervisorId: teams.supervisorId,
      memberIds: sql<string[]>`coalesce((
        select array_agg(${teamMembers.userId}) from ${teamMembers}
        where ${teamMembers.teamId} = ${teams.id}
      ), '{}')`,
    })
    .from(teams);

/**
 * Sends the organisation's teams to core and points its records at the units they merged
 * into. Leaves the organisation unadopted when teams arrived while core answered: the next
 * run sends those too.
 */
const adopt = async (orgId: string) => {
  const local = await withOrg(orgId, async (tx) => ((await adoptedAt(tx)) ? null : ownTeams(tx)));

  if (!local) return;

  const ids: Record<string, string> = local.length
    ? (await core.forOrg(orgId).units.import({ units: local })).ids
    : {};

  const moves = new Map(Object.entries(ids).filter(([given, kept]) => given !== kept));

  await withOrg(orgId, async (tx) => {
    await lock(tx, orgId);

    const arrived = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(
        local.length
          ? notInArray(
              teams.id,
              local.map((team) => team.id),
            )
          : undefined,
      );

    if (arrived.length) return;

    await remapTeams(tx, moves);
    await markAdopted(tx, orgId);
  });

  logger.info({ orgId, teams: local.length, merged: moves.size }, 'sales teams went to core');
};

/** Core's units as the copy: changed ones updated, members replaced, gone ones forgotten. */
const copy = (orgId: string, units: Unit[]) =>
  withOrg(orgId, async (tx) => {
    await lock(tx, orgId);

    // The import script brought teams core hasn't got yet: they go there first.
    if (!(await adoptedAt(tx))) return false;

    const ids = units.map((unit) => unit.id);

    if (units.length) {
      await tx
        .insert(teams)
        .values(
          units.map((unit) => ({
            id: unit.id,
            orgId,
            kind: unit.kind,
            name: unit.name,
            code: unit.code,
            parentId: unit.parentId,
            supervisorId: unit.supervisorId,
          })),
        )
        .onConflictDoUpdate({
          target: teams.id,
          set: {
            kind: sql`excluded.kind`,
            name: sql`excluded.name`,
            code: sql`excluded.code`,
            parentId: sql`excluded.parent_id`,
            supervisorId: sql`excluded.supervisor_id`,
            updatedAt: new Date(),
          },
          setWhere: sql`(${teams.kind}, ${teams.name}, ${teams.code}, ${teams.parentId}, ${teams.supervisorId})
            is distinct from (excluded.kind, excluded.name, excluded.code, excluded.parent_id, excluded.supervisor_id)`,
        });
    }

    const gone = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(ids.length ? notInArray(teams.id, ids) : undefined);

    if (gone.length) {
      const goneIds = gone.map((team) => team.id);

      await forgetTeams(tx, goneIds);
      await tx.delete(teams).where(inArray(teams.id, goneIds));
    }

    await tx.delete(teamMembers);

    const members = units.flatMap((unit) =>
      [...new Set(unit.memberIds)].map((userId) => ({ orgId, teamId: unit.id, userId })),
    );

    if (members.length) await tx.insert(teamMembers).values(members);

    await tx.update(unitSync).set({ syncedAt: new Date() });

    return true;
  });

/** Tries before giving up when the import script keeps bringing teams mid-sync. */
const ATTEMPTS = 3;

/**
 * Makes `sales_teams` core's branches and departments: the organisation's own go to core first,
 * once. Safe to run any number of times, at once too.
 */
export const resyncUnits = async (orgId: string, attempt = 1): Promise<void> => {
  await adopt(orgId);

  const { data } = await core.forOrg(orgId).units.list({});

  if (await copy(orgId, data)) return;

  if (attempt >= ATTEMPTS) {
    throw new Error(`sales teams of ${orgId} kept changing while they went to core`);
  }

  await resyncUnits(orgId, attempt + 1);
};
