import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addEbarimtConfig } from '#/test/fake-ebarimt.ts';

const SETTINGS = { skip: true, sendEmail: true, buyer: { useDealCompany: true } };

describe('ebarimt settings', () => {
  it('is unsaved until saved, then reads back what was saved', async () => {
    const client = clientAs('org-e1');

    await expect(client.ebarimt.settings()).resolves.toBeNull();

    await client.ebarimt.saveSettings(SETTINGS);

    await expect(client.ebarimt.settings()).resolves.toMatchObject({
      ...SETTINGS,
      checkTaxpayerUrl: 'https://ebarimt-bridge.erkhet.biz',
    });

    await client.ebarimt.saveSettings({ checkTaxpayerUrl: 'https://tax.example.com/check' });

    await expect(client.ebarimt.settings()).resolves.toMatchObject({
      checkTaxpayerUrl: 'https://tax.example.com/check',
      skip: false,
      sendEmail: false,
    });
    await expect(clientAs('org-e1-other').ebarimt.settings()).resolves.toBeNull();
  });

  it('refuses a malformed taxpayer lookup address', async () => {
    await expect(
      clientAs('org-e2').ebarimt.saveSettings({ checkTaxpayerUrl: 'not an address' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('keeps one setting per stage, and drops it with the stage', async () => {
    const client = clientAs('org-e3');
    const { pipeline, stages } = await pipelineWith(client, ['New', 'Paid']);
    const paid = stages[1]?.id ?? '';

    const branch = addEbarimtConfig('org-e3', { name: 'Branch', posApiUrl: 'http://pos.test' });

    await client.ebarimt.saveStageConfig({ stageId: paid, kind: 'put', title: 'Paid' });
    await client.ebarimt.saveStageConfig({
      stageId: paid,
      kind: 'put',
      title: 'Paid by card',
      overrides: { ebarimtId: branch.id, paymentCodes: { visa: 'PAYMENT_CARD' } },
    });

    await expect(client.ebarimt.stageConfigs()).resolves.toMatchObject([
      {
        stageId: paid,
        stageName: 'Paid',
        title: 'Paid by card',
        overrides: { ebarimtId: branch.id, paymentCodes: { visa: 'PAYMENT_CARD' } },
      },
    ]);
    // An eBarimt config core doesn't have, such as another organisation's, is refused.
    await expect(
      client.ebarimt.saveStageConfig({
        stageId: paid,
        kind: 'put',
        title: 'Paid',
        overrides: { ebarimtId: addEbarimtConfig('org-e3-other', { posApiUrl: 'http://x' }).id },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'No such eBarimt config' });
    await expect(clientAs('org-e3-other').ebarimt.stageConfigs()).resolves.toEqual([]);
    await expect(
      client.ebarimt.saveStageConfig({ stageId: 'nowhere', kind: 'put', title: 'X' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await client.pipelines.remove({ id: pipeline.id });

    await expect(client.ebarimt.stageConfigs()).resolves.toEqual([]);
  });

  it('needs ebarimt.view to read and ebarimt.manage to change', async () => {
    const nobody = clientAs('org-e5', [permission('deal.view')]);
    const viewer = clientAs('org-e5', [permission('ebarimt.view')]);
    const forbidden = { code: 'FORBIDDEN' };

    await expect(nobody.ebarimt.settings()).rejects.toMatchObject(forbidden);
    await expect(nobody.ebarimt.receipts({})).rejects.toMatchObject(forbidden);
    await expect(viewer.ebarimt.settings()).resolves.toBeNull();
    await expect(viewer.ebarimt.saveSettings(SETTINGS)).rejects.toMatchObject(forbidden);
    await expect(viewer.ebarimt.resend({ id: 'x' })).rejects.toMatchObject(forbidden);
  });
});
