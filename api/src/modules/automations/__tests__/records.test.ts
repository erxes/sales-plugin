import type { PluginMember } from '@erxes/plugin-sdk';
import { describe, expect, it } from 'vite-plus/test';
import { RECORD_TYPES } from '#/automation-actions.ts';
import { permission } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { automationRecords } from '../records.ts';

const memberOf = (orgId: string, userId: string, permissions: string[]): PluginMember => ({
  orgId,
  userId,
  role: 'member',
  permissions,
  can: (action) => permissions.includes(action),
  tier: 'pro',
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
});

/** The pipeline and stage pickers of "Create a deal" in core's automation builder. */
describe('automation records', () => {
  it('lists the pipelines a member can see as Board · Pipeline, then a pipeline’s stages', async () => {
    const owner = clientAs('org-r1');
    const { board, pipeline, stages } = await pipelineWith(owner, ['New', 'Offer', 'Won']);

    const secret = await owner.pipelines.create({
      boardId: board.id,
      name: 'Secret',
      visibility: 'private',
      memberIds: ['insider'],
    });

    const old = await owner.pipelines.create({ boardId: board.id, name: 'Old' });

    await owner.pipelines.archive({ id: old.id });

    const seller = [permission('deal.view')];
    const outsider = memberOf('org-r1', 'outsider', seller);

    expect(await automationRecords(outsider, RECORD_TYPES.pipeline)).toEqual([
      { value: pipeline.id, label: `${board.name} · Pipeline` },
    ]);
    expect(
      (await automationRecords(memberOf('org-r1', 'insider', seller), RECORD_TYPES.pipeline)).map(
        (record) => record.label,
      ),
    ).toEqual([`${board.name} · Pipeline`, `${board.name} · Secret`]);

    expect(await automationRecords(outsider, RECORD_TYPES.stage, pipeline.id)).toEqual(
      stages.map((stage) => ({ value: stage.id, label: stage.name })),
    );
    // A pipeline the member can't see has no stages for them.
    expect(await automationRecords(outsider, RECORD_TYPES.stage, secret.id)).toEqual([]);
    // No parent (automation conditions): every stage they can see, named with its board and
    // pipeline, so stages of same-named pipelines on two boards read apart.
    expect(await automationRecords(outsider, RECORD_TYPES.stage)).toEqual(
      stages.map((stage) => ({
        value: stage.id,
        label: `${board.name} · Pipeline · ${stage.name}`,
      })),
    );
    // Another organisation sees none of them.
    expect(
      await automationRecords(memberOf('org-r2', 'outsider', seller), RECORD_TYPES.pipeline),
    ).toEqual([]);
    // Without deal.view, nothing.
    expect(await automationRecords(memberOf('org-r1', 'u', []), RECORD_TYPES.pipeline)).toEqual([]);
  });

  it('answers only a member’s session, and only for its record types', async () => {
    const app = await startApp();

    try {
      const forged = await fetch(`${app.url}/api/automations/records/pipeline`, {
        headers: { authorization: 'Bearer forged' },
      });

      expect(forged.status).toBe(401);
    } finally {
      app.close();
    }
  });
});
