import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addEbarimtConfig, coreRegister, register } from '#/test/fake-ebarimt.ts';
import { startPosApi } from '#/test/fake-posapi.ts';
import { deliverJobs } from '#/test/jobs.ts';

// A POS order's receipts are its till's, issued at the shop's PosAPI and pushed with the order:
// sales sends none of its own. Every receipt that went through, the till's and a deal's, goes to
// core's register.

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
  register.down = false;
});

afterAll(async () => {
  app.close();
  await posApi.close();
});

const RECORD_JOB = 'ebarimt.record';

/** eBarimt on, a POS that issues receipts and one product. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const config = addEbarimtConfig(orgId, { companyName: 'Cafe LLC', posApiUrl: posApi.url });

  await client.ebarimt.saveSettings({ checkTaxpayerUrl: posApi.checkTaxpayerUrl });

  const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1' });
  const { token } = await client.pos.create({ name: 'Till', issueEbarimt: true });

  return { client, token, tea, ebarimtId: config.id };
};

const paidOrder = (productId: string, fields: Record<string, unknown> = {}) => ({
  id: 'o1',
  number: 'N-o1',
  createdAt: '2026-11-14T02:00:00Z',
  paidAt: '2026-11-14T02:05:00Z',
  status: 'complete',
  cashAmount: 11_000,
  lines: [{ productId, name: 'Tea', quantity: 2, unitPrice: 5_500 }],
  ...fields,
});

/** The till's receipt as its shop's PosAPI issued it. */
const issued = (ebarimtId: string, fields: Record<string, unknown> = {}) => ({
  id: 'till-r1',
  kind: 'put',
  status: 'success',
  ebarimtId,
  type: 'B2C_RECEIPT',
  consumerNo: '12345678',
  totalAmount: 11_000,
  totalVat: 991,
  totalCityTax: 0,
  billId: 'till-bill-1',
  billDate: '2026-11-14 10:00:00',
  lottery: 'AB 12345678',
  qrData: 'qr-till',
  error: null,
  inactiveAt: null,
  request: { totalAmount: 110 },
  response: { status: 'SUCCESS' },
  ...fields,
});

/** The till's return of `till-r1`. */
const giveBack = (ebarimtId: string) => ({
  id: 'till-r2',
  kind: 'return',
  status: 'success',
  returnOfId: 'till-r1',
  ebarimtId,
  type: 'B2C_RECEIPT',
  totalAmount: 11_000,
  billId: 'till-bill-1',
  billDate: '2026-11-14 10:00:00',
  request: { id: 'till-bill-1', date: '2026-11-14 10:00:00' },
});

const returned = {
  status: 'return',
  returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
};

describe('POS orders’ receipts', () => {
  it('are never sent by sales: a paid order and its return reach no PosAPI', async () => {
    const { client, token, tea } = await setUp('org-e1');
    const before = { puts: posApi.puts.length, returns: posApi.returns.length };

    await app.callPos(token, '/orders', { orders: [paidOrder(tea.id)] });
    await app.callPos(token, '/orders', { orders: [paidOrder(tea.id, returned)] });

    expect(posApi.puts.length).toBe(before.puts);
    expect(posApi.returns.length).toBe(before.returns);
    await expect(client.ebarimt.receipts({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [],
    });
  });

  it('go to core’s register as the till issued them, its return against its receipt', async () => {
    const { client, token, tea, ebarimtId } = await setUp('org-e2');

    const pushed = await app.callPos(token, '/orders', {
      orders: [paidOrder(tea.id, { receipts: [issued(ebarimtId)] })],
    });

    expect(pushed.status).toBe(200);

    const [put] = coreRegister('org-e2');
    const { items } = await client.ebarimt.receipts({ contentType: 'pos_order' });

    expect(put?.input).toMatchObject({
      kind: 'put',
      status: 'success',
      buyerType: 'B2C_RECEIPT',
      consumerNo: '12345678',
      totalAmount: 11_000,
      totalVat: 991,
      billId: 'till-bill-1',
      billDate: '2026-11-14 10:00:00',
      lottery: 'AB 12345678',
      qrData: 'qr-till',
      referenceType: 'pos_order',
      referenceId: items[0]?.contentId,
      referenceNumber: 'N-o1',
      settingsId: ebarimtId,
      request: { totalAmount: 110 },
      response: { status: 'SUCCESS' },
    });
    expect(put?.input.dedupeKey).toMatch(/^till:.+:till-r1$/);
    expect(items[0]?.coreReceiptId).toBe(put?.receipt.id);

    await app.callPos(token, '/orders', {
      orders: [
        paidOrder(tea.id, {
          ...returned,
          receipts: [
            issued(ebarimtId, { inactiveAt: '2026-11-14T03:00:00Z' }),
            giveBack(ebarimtId),
          ],
        }),
      ],
    });

    // The receipt stays recorded once; its return cancels it in core.
    expect(coreRegister('org-e2').map((one) => one.input.kind)).toEqual(['put', 'return']);
    expect(coreRegister('org-e2')[1]?.input).toMatchObject({ previousId: put?.receipt.id });
    expect(put?.receipt.inactiveAt).not.toBeNull();
  });

  it('wait for core to answer, then their job records each once', async () => {
    const { client, token, tea, ebarimtId } = await setUp('org-e3');
    const order = paidOrder(tea.id, { receipts: [issued(ebarimtId)] });

    register.down = true;
    await app.callPos(token, '/orders', { orders: [order] });

    expect(coreRegister('org-e3')).toEqual([]);
    await expect(client.ebarimt.receipts({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [{ status: 'success', coreReceiptId: null }],
    });
    // Core still away: the job comes back.
    expect(await deliverJobs(app, 'org-e3', RECORD_JOB)).toEqual([500]);

    register.down = false;

    expect(await deliverJobs(app, 'org-e3', RECORD_JOB)).toEqual([204]);
    // Delivered again, and the order pushed again: still one record.
    expect(await deliverJobs(app, 'org-e3', RECORD_JOB)).toEqual([204]);
    await app.callPos(token, '/orders', { orders: [order] });
    expect(coreRegister('org-e3')).toHaveLength(1);
  });

  it('that failed at the shop’s PosAPI stay out of the register', async () => {
    const { token, tea, ebarimtId } = await setUp('org-e4');

    await app.callPos(token, '/orders', {
      orders: [
        paidOrder(tea.id, {
          receipts: [issued(ebarimtId, { status: 'failed', billId: null, error: 'PosAPI down' })],
        }),
      ],
    });

    expect(coreRegister('org-e4')).toEqual([]);
  });
});

describe('a deal’s receipts', () => {
  it('go to core’s register once PosAPI issued them, and their returns with them', async () => {
    const { client } = await setUp('org-e5');
    const { stages } = await pipelineWith(client, ['New', 'Paid', 'Returned']);
    const [open = '', paid = '', back = ''] = stages.map((stage) => stage.id);
    const phone = await addProduct('org-e5', { name: 'Phone', price: 110_000 });

    await client.ebarimt.saveStageConfig({ stageId: paid, kind: 'put', title: 'Paid' });
    await client.ebarimt.saveStageConfig({ stageId: back, kind: 'return', title: 'Returned' });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Phone sale',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    const [receipt] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(coreRegister('org-e5').map((one) => one.input)).toMatchObject([
      {
        kind: 'put',
        referenceType: 'deal',
        referenceId: deal.id,
        dedupeKey: receipt?.key,
        billId: receipt?.billId,
        totalAmount: 110_000,
      },
    ]);

    await client.deals.move({ id: deal.id, stageId: back });

    expect(coreRegister('org-e5').map((one) => one.input)).toMatchObject([
      { kind: 'put' },
      { kind: 'return', previousId: coreRegister('org-e5')[0]?.receipt.id },
    ]);
  });
});
