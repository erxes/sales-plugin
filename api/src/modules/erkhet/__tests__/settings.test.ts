import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { auditOf, clientAs, pipelineWith } from '#/test/client.ts';

const connection = {
  url: 'https://erkhet.example',
  apiKey: 'key',
  apiSecret: 'secret',
  apiToken: 'token',
  userEmail: 'books@shop.mn',
};

describe('erkhet settings', () => {
  it('keeps the secret and token on the server and keeps them when left out', async () => {
    const client = clientAs('org-es1');

    await expect(client.erkhet.settings()).resolves.toBeNull();
    await expect(
      client.erkhet.saveSettings({ ...connection, apiSecret: undefined }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const saved = await client.erkhet.saveSettings(connection);

    expect(saved).toMatchObject({ url: connection.url, hasSecret: true, defaultPay: 'debtAmount' });
    expect(saved).not.toHaveProperty('apiSecret');
    expect(saved).not.toHaveProperty('apiToken');

    await client.erkhet.saveSettings({
      ...connection,
      apiSecret: undefined,
      apiToken: undefined,
      userEmail: 'other@shop.mn',
      customerCategoryCode: 'C1',
    });

    await expect(client.erkhet.settings()).resolves.toMatchObject({
      userEmail: 'other@shop.mn',
      customerCategoryCode: 'C1',
      hasSecret: true,
    });
    expect(await auditOf('org-es1')).toContain('sales.erkhet.settings.saved');
    await expect(clientAs('org-es1-other').erkhet.settings()).resolves.toBeNull();
  });

  it('sets one config per stage and per POS', async () => {
    const client = clientAs('org-es2');
    const { stages } = await pipelineWith(client, ['New', 'Sold']);
    const sold = stages[1]?.id ?? '';
    const till = await client.pos.create({ name: 'Till' });

    await client.erkhet.saveStageConfig({ stageId: sold, kind: 'sale', title: 'Sold' });
    await client.erkhet.saveStageConfig({
      stageId: sold,
      kind: 'move',
      title: 'Moved',
      dateKind: 'created',
    });

    const configs = await client.erkhet.stageConfigs();

    expect(configs).toMatchObject([
      { stageId: sold, kind: 'move', title: 'Moved', stageName: 'Sold' },
    ]);

    await client.erkhet.savePosConfig({ posId: till.id, account: '1201', location: '01' });
    await expect(client.erkhet.posConfigs()).resolves.toMatchObject([
      { posId: till.id, posName: 'Till', account: '1201', enabled: true },
    ]);

    await expect(
      client.erkhet.saveStageConfig({ stageId: 'missing', kind: 'sale', title: 'X' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await client.erkhet.removeStageConfig({ id: configs[0]?.id ?? '' });
    await expect(client.erkhet.stageConfigs()).resolves.toEqual([]);
    await expect(clientAs('org-es2-other').erkhet.posConfigs()).resolves.toEqual([]);
  });

  it('refuses members without the Erkhet permissions', async () => {
    const viewer = clientAs('org-es3', [permission('erkhet.view')]);
    const stranger = clientAs('org-es3', [permission('deal.view')]);

    await expect(viewer.erkhet.settings()).resolves.toBeNull();
    await expect(viewer.erkhet.saveSettings(connection)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(stranger.erkhet.syncLogs({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.erkhet.retry({ id: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
