import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { startPosApi } from '#/test/fake-posapi.ts';
import { deliverJobs } from '#/test/jobs.ts';

// Core signs each job; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const posApi = await startPosApi();
const app = await startApp();

afterEach(() => {
  Object.assign(posApi.control, { refuse: false, down: false, delayMs: 0 });
});

afterAll(async () => {
  app.close();
  await posApi.close();
});

const JOB = 'ebarimt.send';

/** eBarimt on, a POS that issues receipts and one product. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);

  await client.ebarimt.saveSettings({
    companyName: 'Cafe LLC',
    posApiUrl: posApi.url,
    checkTaxpayerUrl: posApi.checkTaxpayerUrl,
    merchantTin: '12345678901',
    districtCode: '0101',
    classificationCode: '1234567',
  });

  const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1' });
  const { token } = await client.pos.create({ name: 'Till', issueEbarimt: true });

  const paidOrder = (id: string, fields: Record<string, unknown> = {}) => ({
    id,
    number: `N-${id}`,
    createdAt: '2026-11-14T02:00:00Z',
    paidAt: '2026-11-14T02:05:00Z',
    status: 'complete',
    cashAmount: 11_000,
    lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_500 }],
    ...fields,
  });

  const push = (order: ReturnType<typeof paidOrder>) =>
    app.callPos(token, '/orders', { orders: [order] });

  const receipts = async () =>
    (await client.ebarimt.receipts({ contentType: 'pos_order' })).items.toReversed();

  return { client, paidOrder, push, receipts };
};

/** Puts the receipt back where a crash leaves it: pending, sent `sentAgo` ago or never. */
const crashed = (orgId: string, id: string, sentAgo: string | null) =>
  withOrg(orgId, (tx) =>
    tx.execute(sql`update sales_ebarimt_receipts
      set status = 'pending', error = null, bill_id = null,
        sent_at = case when ${sentAgo}::interval is null then null else now() - ${sentAgo}::interval end
      where id = ${id}`),
  );

describe('eBarimt receipts outlive failures', () => {
  it('issues a receipt PosAPI never got through its job, and a pushed-again order adds none', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d1');
    const before = posApi.puts.length;

    posApi.control.down = true;

    const pushed = await push(paidOrder('o1'));

    expect(pushed.status).toBe(200);
    expect(await receipts()).toMatchObject([{ kind: 'put', status: 'failed', response: null }]);

    // The till pushes the paid order again: the order was already paid, so no new receipt.
    await push(paidOrder('o1'));
    posApi.control.down = false;

    expect(await deliverJobs(app, 'org-d1', JOB)).toEqual([204]);
    const [issued] = await receipts();

    expect(issued).toMatchObject({ status: 'success' });
    expect(issued?.billId).toBeTruthy();
    expect(posApi.puts.length).toBe(before + 1);

    // Core delivering the job again changes nothing.
    expect(await deliverJobs(app, 'org-d1', JOB)).toEqual([204]);
    expect(posApi.puts.length).toBe(before + 1);
  });

  it('keeps the job retrying while PosAPI stays down', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d2');

    posApi.control.down = true;
    await push(paidOrder('o1'));

    expect(await deliverJobs(app, 'org-d2', JOB)).toEqual([500]);
    expect(await receipts()).toMatchObject([{ status: 'failed' }]);
  });

  it('takes over a receipt a crash left pending, once its send is stuck', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d3');

    await push(paidOrder('o1'));

    const [issued] = await receipts();
    const before = posApi.puts.length;

    // The process died after the order committed, before it sent the receipt.
    await crashed('org-d3', issued?.id ?? '', null);
    expect(await deliverJobs(app, 'org-d3', JOB)).toEqual([204]);
    expect(posApi.puts.length).toBe(before + 1);

    // The process died while it sent: another send waits two minutes before it takes over.
    await crashed('org-d3', issued?.id ?? '', '30 seconds');
    expect(await deliverJobs(app, 'org-d3', JOB)).toEqual([500]);
    expect(posApi.puts.length).toBe(before + 1);

    await crashed('org-d3', issued?.id ?? '', '3 minutes');
    expect(await deliverJobs(app, 'org-d3', JOB)).toEqual([204]);
    expect(await receipts()).toMatchObject([{ status: 'success' }]);
    expect(posApi.puts.length).toBe(before + 2);
  });

  it('sends a receipt once when several sends reach it at the same time', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d4');

    posApi.control.down = true;
    await push(paidOrder('o1'));

    const before = posApi.puts.length;

    Object.assign(posApi.control, { down: false, delayMs: 200 });

    const statuses = await Promise.all([1, 2, 3].map(() => deliverJobs(app, 'org-d4', JOB)));

    // One send took it; the others found it pending and come back later.
    expect(statuses.flat().toSorted((a, b) => a - b)).toEqual([204, 500, 500]);
    expect(posApi.puts.length).toBe(before + 1);
    expect(await receipts()).toMatchObject([{ status: 'success' }]);
  });

  it('returns a receipt only once it is issued, when the order is returned meanwhile', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d5');

    await push(paidOrder('o1'));

    const [issued] = await receipts();

    await crashed('org-d5', issued?.id ?? '', '30 seconds');
    await push(
      paidOrder('o1', {
        status: 'return',
        returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
      }),
    );

    // The receipt is still being issued: the return waits for it.
    expect(await receipts()).toMatchObject([
      { kind: 'put', status: 'pending' },
      { kind: 'return', status: 'pending', returnOfId: issued?.id },
    ]);
    expect(await deliverJobs(app, 'org-d5', JOB)).toEqual([500, 500]);

    const returns = posApi.returns.length;

    await crashed('org-d5', issued?.id ?? '', '3 minutes');

    // In the order queued: the receipt goes, then its return.
    expect(await deliverJobs(app, 'org-d5', JOB)).toEqual([204, 204]);
    expect(posApi.returns.length).toBe(returns + 1);
    const [returned, giveBack] = await receipts();

    expect(returned).toMatchObject({ kind: 'put', status: 'success' });
    expect(returned?.inactiveAt).toBeInstanceOf(Date);
    expect(giveBack).toMatchObject({ kind: 'return', status: 'success' });
  });

  it('issues a deal’s receipt through its job when PosAPI was down as the deal moved', async () => {
    const { client } = await setUp('org-d6');
    const { stages } = await pipelineWith(client, ['New', 'Paid']);
    const [open, paid] = stages.map((stage) => stage.id);
    const phone = await addProduct('org-d6', { name: 'Phone', price: 110_000 });

    await client.ebarimt.saveStageConfig({ stageId: paid ?? '', kind: 'put', title: 'Paid' });

    const deal = await client.deals.create({
      stageId: open ?? '',
      name: 'Phone sale',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    posApi.control.down = true;

    await expect(client.deals.move({ id: deal.id, stageId: paid ?? '' })).resolves.toMatchObject({
      stageId: paid,
    });

    posApi.control.down = false;

    expect(await deliverJobs(app, 'org-d6', JOB)).toEqual([204]);
    await expect(client.ebarimt.receipts({ contentId: deal.id })).resolves.toMatchObject({
      items: [{ status: 'success', totalAmount: 110_000 }],
    });
  });

  it('cancels a receipt PosAPI never issued once its sale is returned', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d7');

    posApi.control.down = true;
    await push(paidOrder('o1'));
    await push(
      paidOrder('o1', {
        status: 'return',
        returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
      }),
    );
    posApi.control.down = false;

    const before = posApi.puts.length;

    // The job finds the receipt cancelled: nothing goes to PosAPI, nothing comes back.
    expect(await deliverJobs(app, 'org-d7', JOB)).toEqual([204]);
    expect(posApi.puts.length).toBe(before);
    expect(await receipts()).toMatchObject([
      {
        kind: 'put',
        status: 'failed',
        error: 'The sale was returned before its receipt was issued',
      },
    ]);
    expect((await receipts())[0]?.inactiveAt).toBeInstanceOf(Date);
  });

  it('leaves a receipt PosAPI refused for a member to send again', async () => {
    const { push, paidOrder, receipts } = await setUp('org-d8');

    posApi.control.refuse = true;
    await push(paidOrder('o1'));
    posApi.control.refuse = false;

    const before = posApi.puts.length;

    expect(await deliverJobs(app, 'org-d8', JOB)).toEqual([204]);
    expect(posApi.puts.length).toBe(before);
    expect(await receipts()).toMatchObject([{ status: 'failed' }]);
  });

  it('issues only the later stage’s receipt when the earlier one never reached PosAPI', async () => {
    const { client } = await setUp('org-d9');
    const { stages } = await pipelineWith(client, ['New', 'Paid', 'Delivered']);
    const [open = '', paid = '', delivered = ''] = stages.map((stage) => stage.id);
    const phone = await addProduct('org-d9', { name: 'Phone', price: 110_000 });

    await client.ebarimt.saveStageConfig({ stageId: paid, kind: 'put', title: 'Paid' });
    await client.ebarimt.saveStageConfig({ stageId: delivered, kind: 'put', title: 'Delivered' });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Phone sale',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    posApi.control.down = true;
    await client.deals.move({ id: deal.id, stageId: paid });
    posApi.control.down = false;
    await client.deals.move({ id: deal.id, stageId: delivered });

    const before = posApi.puts.length;

    await deliverJobs(app, 'org-d9', JOB);
    expect(posApi.puts.length).toBe(before);

    const { items } = await client.ebarimt.receipts({ contentId: deal.id });
    const active = items.filter((receipt) => !receipt.inactiveAt);

    expect(active).toMatchObject([{ status: 'success', stageId: delivered }]);
  });
});
