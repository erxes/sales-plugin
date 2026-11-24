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
      checkTaxpayerUrl: 'https://api.ebarimt.mn/api/info/check',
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

  it('keeps product rules and groups per organisation', async () => {
    const client = clientAs('org-e4');

    const rule = await client.ebarimtRules.create({
      title: 'Books',
      kind: 'vat',
      taxType: 'VAT_FREE',
      taxCode: '305',
      categoryIds: ['books'],
    });

    expect(rule).toMatchObject({ kind: 'vat', taxType: 'VAT_FREE', taxPercent: null });

    await expect(
      client.ebarimtRules.update({
        id: rule.id,
        rule: { title: 'Alcohol', kind: 'ctax', taxPercent: 2, productIds: ['vodka'] },
      }),
    ).resolves.toMatchObject({ kind: 'ctax', taxType: null, taxPercent: 2 });
    await expect(
      client.ebarimtRules.create({ title: 'Empty', kind: 'ctax', taxPercent: 1 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const group = await client.ebarimtGroups.create({ mainProductId: 'a', subProductId: 'b' });

    await expect(
      client.ebarimtGroups.create({ mainProductId: 'a', subProductId: 'c' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      client.ebarimtGroups.create({ mainProductId: 'd', subProductId: 'd' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const other = clientAs('org-e4-other');

    await expect(other.ebarimtRules.list()).resolves.toEqual([]);
    await expect(other.ebarimtGroups.list()).resolves.toEqual([]);
    await expect(other.ebarimtRules.remove({ id: rule.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await client.ebarimtRules.remove({ id: rule.id });
    await client.ebarimtGroups.remove({ id: group.id });

    await expect(client.ebarimtRules.list()).resolves.toEqual([]);
    await expect(client.ebarimtGroups.list()).resolves.toEqual([]);
  });

  it("refuses a rule for a stage the organisation doesn't have", async () => {
    const { stages } = await pipelineWith(clientAs('org-e5-other'));
    const client = clientAs('org-e5');
    const rule = { title: 'Books', kind: 'ctax' as const, taxPercent: 1, categoryIds: ['books'] };

    // The rule would apply only in that stage, so it would never apply.
    await expect(
      client.ebarimtRules.create({ ...rule, stageIds: [stages[0]?.id ?? ''] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'No such stage' });

    const { stages: own } = await pipelineWith(client);
    const saved = await client.ebarimtRules.create({ ...rule, stageIds: [own[0]?.id ?? ''] });

    await expect(
      client.ebarimtRules.update({ id: saved.id, rule: { ...rule, stageIds: ['gone'] } }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'No such stage' });
  });

  it('needs ebarimt.view to read and ebarimt.manage to change', async () => {
    const nobody = clientAs('org-e5', [permission('deal.view')]);
    const viewer = clientAs('org-e5', [permission('ebarimt.view')]);
    const forbidden = { code: 'FORBIDDEN' };

    await expect(nobody.ebarimt.settings()).rejects.toMatchObject(forbidden);
    await expect(nobody.ebarimt.receipts({})).rejects.toMatchObject(forbidden);
    await expect(nobody.ebarimtRules.list()).rejects.toMatchObject(forbidden);
    await expect(viewer.ebarimt.settings()).resolves.toBeNull();
    await expect(viewer.ebarimt.saveSettings(SETTINGS)).rejects.toMatchObject(forbidden);
    await expect(viewer.ebarimt.resend({ id: 'x' })).rejects.toMatchObject(forbidden);
    await expect(
      viewer.ebarimtGroups.create({ mainProductId: 'a', subProductId: 'b' }),
    ).rejects.toMatchObject(forbidden);
  });
});
