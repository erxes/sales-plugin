import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { ALL_PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { resyncUnits } from '#/modules/teams/sync.ts';
import { router } from '#/router.ts';
import { addUnit } from './fake-units.ts';

/** A member of `orgId` holding `permissions`, as core's session check hands them over. */
export const memberOf = (
  orgId: string,
  permissions: string[] = ALL_PERMISSIONS,
  userId = `user-${orgId}`,
  agentKeyId?: string,
): PluginMember => ({
  userId,
  agentKeyId,
  orgId,
  role: 'member',
  permissions,
  can: (action) => permissions.includes(action),
  tier: 'pro',
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
});

/** The typed client the UI uses, served in-process as this member. */
export const clientAs = (...member: Parameters<typeof memberOf>) =>
  createRouterClient(router, { context: { member: memberOf(...member) } });

/** What the plugin published through core_publish_event in an organisation, oldest first. */
export const eventsOf = async (orgId: string) => {
  const result = await withOrg(orgId, (tx) =>
    tx.execute<{
      type: string;
      payload: Record<string, unknown>;
      notify: unknown;
      summary: string | null;
      subjectId: string | null;
      entityType: string | null;
      entityId: string | null;
      actorUserId: string | null;
      agentKeyId: string | null;
    }>(
      sql`select type, payload, notify, summary, subject_id as "subjectId",
        entity_type as "entityType", entity_id as "entityId", actor_user_id as "actorUserId",
        agent_key_id as "agentKeyId" from test_core_events order by id`,
    ),
  );

  return result.rows;
};

/** The audit actions the plugin recorded in an organisation, oldest first. */
export const auditOf = async (orgId: string) => {
  const result = await withOrg(orgId, (tx) =>
    tx.execute<{ action: string }>(sql`select action from test_core_audit order by id`),
  );

  return result.rows.map((row) => row.action);
};

/** A board with one pipeline and stages named after `stageNames`. */
export const pipelineWith = async (
  client: ReturnType<typeof clientAs>,
  stageNames: string[] = ['New', 'Won'],
) => {
  const board = await client.boards.create({ name: `Board ${Math.random()}` });

  const pipeline = await client.pipelines.create({
    boardId: board.id,
    name: 'Pipeline',
    stages: stageNames.map((name) => ({
      name,
      probability: name === 'Won' ? ('won' as const) : ('10' as const),
    })),
  });

  const detail = await client.pipelines.get({ id: pipeline.id });

  return { board, pipeline: detail, stages: detail.stages };
};

/** The filter bar's conditions as a list gets them: core's condition group as JSON. */
export const listFilter = (rules: unknown[], match: 'all' | 'any' = 'all') =>
  JSON.stringify({ match, rules });

/** A branch or department added in core, once sales has copied it. */
export const unitIn = async (orgId: string, fields: Parameters<typeof addUnit>[1]) => {
  const unit = addUnit(orgId, fields);

  await resyncUnits(orgId);

  return unit;
};
