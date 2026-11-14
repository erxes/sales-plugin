import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { permission, type Permission } from '#/core.ts';
import { db } from '#/db/client.ts';
import { router } from '#/router.ts';

/** Every permission sales names: an owner's role. */
export const ALL: Permission[] = [
  permission('deal.view'),
  permission('deal.manage'),
  permission('deal.archive'),
  permission('deal.remove'),
  permission('board.manage'),
  permission('pipeline.manage'),
  permission('pos.view'),
  permission('pos.manage'),
  permission('pos_order.view'),
  permission('pos_order.change_payments'),
  permission('pos_cover.view'),
  permission('pos_cover.manage'),
  permission('ebarimt.view'),
  permission('ebarimt.manage'),
];

/** The typed client the UI uses, served in-process as this member. */
export const clientAs = (orgId: string, permissions: string[] = ALL, userId = `user-${orgId}`) => {
  const member: PluginMember = {
    userId,
    orgId,
    role: 'member',
    permissions,
    can: (action) => permissions.includes(action),
    tier: 'pro',
    access: 'full',
    canChange: () => true,
  };

  return createRouterClient(router, { context: { member } });
};

/** What the plugin published through core_publish_event in an organisation, oldest first. */
export const eventsOf = async (orgId: string) => {
  const result = await db.execute<{
    type: string;
    payload: Record<string, unknown>;
    notify: unknown;
  }>(sql`select type, payload, notify from test_core_events where org_id = ${orgId} order by id`);

  return result.rows;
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
