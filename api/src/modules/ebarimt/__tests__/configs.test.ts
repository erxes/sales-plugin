import { afterAll, describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addEbarimtConfig, editEbarimtConfig } from '#/test/fake-ebarimt.ts';
import { startPosApi } from '#/test/fake-posapi.ts';

// Which of core's eBarimt configs a deal's receipt goes through: its stage's, its pipeline's,
// else the organisation's default; none, or one turned off, issues nothing.

const posApi = await startPosApi();

// A second merchant's PosAPI, for a pipeline or stage that picks another config.
const branchApi = await startPosApi();

afterAll(async () => {
  await posApi.close();
  await branchApi.close();
});

/** The default config at `posApi`, and a pipeline whose Paid stage issues and Returned returns. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['New', 'Paid', 'Returned']);
  const [open = '', paid = '', returned = ''] = stages.map((stage) => stage.id);

  addEbarimtConfig(orgId, { posApiUrl: posApi.url });
  await client.ebarimt.saveStageConfig({ stageId: paid, kind: 'put', title: 'Paid' });
  await client.ebarimt.saveStageConfig({ stageId: returned, kind: 'return', title: 'Returned' });

  const phone = await addProduct(orgId, { name: 'Phone', price: 110_000, code: 'P1' });

  return { client, pipeline, open, paid, returned, phone };
};

describe('eBarimt configs', () => {
  it("issues through the pipeline's eBarimt config, and returns through the one that issued", async () => {
    const orgId = 'org-r-config';
    const { client, pipeline, open, paid, returned, phone } = await setUp(orgId);

    const branch = addEbarimtConfig(orgId, {
      name: 'Branch',
      posApiUrl: branchApi.url,
      merchantTin: '22222222222',
      vatPercent: 0,
    });

    await client.pipelines.setPayments({ id: pipeline.id, gatewayIds: [], ebarimtId: branch.id });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Branch sale',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    const before = posApi.puts.length;

    await client.deals.move({ id: deal.id, stageId: paid });

    const [issued] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(issued).toMatchObject({ status: 'success', ebarimtId: branch.id, totalVat: 0 });
    expect(branchApi.puts.at(-1)).toMatchObject({ merchantTin: '22222222222', totalVAT: 0 });
    expect(posApi.puts.length).toBe(before);

    // The pipeline going back to the default leaves the receipt with the PosAPI that issued it.
    await client.pipelines.setPayments({ id: pipeline.id, gatewayIds: [], ebarimtId: null });
    await client.deals.move({ id: deal.id, stageId: returned });

    expect(branchApi.returns.at(-1)).toEqual({ id: issued?.billId, date: '2026-11-14 10:00:00' });
  });

  it("issues through a stage's own eBarimt config", async () => {
    const orgId = 'org-r-stage-config';
    const { client, open, paid, phone } = await setUp(orgId);
    const branch = addEbarimtConfig(orgId, { posApiUrl: branchApi.url, posNo: '7' });

    await client.ebarimt.saveStageConfig({
      stageId: paid,
      kind: 'put',
      title: 'Paid',
      overrides: { ebarimtId: branch.id },
    });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Stage sale',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    expect(branchApi.puts.at(-1)).toMatchObject({ posNo: '7' });
    await expect(client.ebarimt.receipts({ contentId: deal.id })).resolves.toMatchObject({
      items: [{ status: 'success', ebarimtId: branch.id }],
    });
  });

  it('keeps the receipt failed while its eBarimt config is off or missing, and sends it once on', async () => {
    const orgId = 'org-r-off';
    const { client, open, paid, phone } = await setUp(orgId);
    const [main] = (await client.payments.options()).ebarimtConfigs;

    editEbarimtConfig(orgId, main?.id ?? '', { status: 'disabled' });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Off',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    const before = posApi.puts.length;

    await client.deals.move({ id: deal.id, stageId: paid });

    const [failed] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(failed).toMatchObject({
      status: 'failed',
      error: 'The eBarimt config Main shop is turned off',
    });
    expect(posApi.puts.length).toBe(before);

    editEbarimtConfig(orgId, main?.id ?? '', { status: 'active' });

    await expect(client.ebarimt.resend({ id: failed?.id ?? '' })).resolves.toMatchObject({
      status: 'success',
    });

    const { client: bare, open: bareOpen, paid: barePaid } = await setUp('org-r-none');
    const [bareConfig] = (await bare.payments.options()).ebarimtConfigs;

    editEbarimtConfig('org-r-none', bareConfig?.id ?? '', { isDefault: false });

    const other = await bare.deals.create({ stageId: bareOpen, name: 'No config' });

    await bare.deals.move({ id: other.id, stageId: barePaid });

    await expect(bare.ebarimt.receipts({ contentId: other.id })).resolves.toMatchObject({
      items: [{ status: 'failed', error: 'No eBarimt config: add one in Settings › eBarimt' }],
    });
  });
});
