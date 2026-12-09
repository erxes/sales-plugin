import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { addCompany, addProduct } from '#/test/fake-core.ts';
import { addRate } from '#/test/fake-rates.ts';
import { startPosApi } from '#/test/fake-posapi.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { receiptPipeline } from './helpers.ts';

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

// A second merchant's PosAPI, for a pipeline or stage that picks another eBarimt config.
const branchApi = await startPosApi();
const app = await startApp();

afterAll(async () => {
  app.close();
  await posApi.close();
  await branchApi.close();
});

/** eBarimt on, a pipeline whose Paid stage issues receipts and Returned stage returns them. */
const setUp = (orgId: string) => receiptPipeline(orgId, posApi);

describe('ebarimt receipts', () => {
  it('issues one receipt when a deal enters a configured stage', async () => {
    const { client, open, paid, phone } = await setUp('org-r1');
    const before = posApi.puts.length;

    const deal = await client.deals.create({
      stageId: open,
      name: 'Phone sale',
      lines: [{ productId: phone.id, quantity: 2 }],
    });

    await expect(client.ebarimt.receipts({ contentId: deal.id })).resolves.toMatchObject({
      items: [],
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    const { items } = await client.ebarimt.receipts({ contentId: deal.id });

    expect(items).toMatchObject([
      {
        kind: 'put',
        status: 'success',
        stageId: paid,
        type: 'B2C_RECEIPT',
        totalAmount: 220_000,
        totalVat: 20_000,
        totalCityTax: 0,
        billId: posApi.bills.at(-1),
        lottery: 'AB 12345678',
      },
    ]);
    expect(posApi.puts.at(-1)).toMatchObject({
      totalAmount: 2200,
      totalVAT: 200,
      merchantTin: '12345678901',
      receipts: [{ taxType: 'VAT_ABLE', items: [{ name: 'P1 - Phone', qty: 2 }] }],
      payments: [{ code: 'CASH', paidAmount: 2200 }],
    });

    // Moving within the stage, or the receipt's job coming after it went, issues nothing new.
    await client.deals.move({ id: deal.id, stageId: paid });
    expect(await deliverJobs(app, 'org-r1', 'ebarimt.send')).toEqual([204]);
    await expect(client.ebarimt.resend({ id: items[0]?.id ?? '' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    expect(posApi.puts.length).toBe(before + 1);
    expect((await eventsOf('org-r1')).map((event) => event.type)).toContain('sales.ebarimt.issued');
    await expect(
      clientAs('org-r1-other').ebarimt.receipts({ contentId: deal.id }),
    ).resolves.toMatchObject({ items: [] });
  });

  it('returns the receipt when the deal enters a return stage', async () => {
    const { client, paid, returned, phone } = await setUp('org-r2');

    const deal = await client.deals.create({
      stageId: paid,
      name: 'Created paid',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    const [issued] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(issued).toMatchObject({ status: 'success', totalAmount: 110_000 });

    await client.deals.move({ id: deal.id, stageId: returned });

    expect(posApi.returns.at(-1)).toEqual({ id: issued?.billId, date: '2026-11-14 10:00:00' });

    const detail = await client.ebarimt.receipt({ id: issued?.id ?? '' });

    expect(detail.inactiveAt).not.toBeNull();
    expect(detail.returns).toMatchObject([{ kind: 'return', status: 'success' }]);
    expect(
      (await eventsOf('org-r2'))
        .filter((event) => event.type.startsWith('sales.ebarimt.'))
        .map((event) => [event.type, event.entityType, event.entityId]),
    ).toEqual([
      ['sales.ebarimt.issued', 'sales.deal', deal.id],
      ['sales.ebarimt.returned', 'sales.deal', deal.id],
    ]);
    await expect(client.ebarimt.returnReceipt({ id: issued?.id ?? '' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(
      client.ebarimt.receiptTotals({ contentId: deal.id, active: true }),
    ).resolves.toEqual([
      {
        kind: 'return',
        status: 'success',
        receipts: 1,
        totalAmount: 110_000,
        totalVat: 10_000,
        totalCityTax: 0,
      },
    ]);
  });

  it('keeps a refused receipt as failed without failing the move, and sends it again', async () => {
    const { client, open, paid, phone } = await setUp('org-r4');

    const deal = await client.deals.create({
      stageId: open,
      name: 'Refused',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    posApi.control.refuse = true;

    await expect(client.deals.move({ id: deal.id, stageId: paid })).resolves.toMatchObject({
      stageId: paid,
    });

    posApi.control.refuse = false;

    const [failed] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(failed).toMatchObject({ status: 'failed', error: 'Merchant not registered' });
    await expect(client.ebarimt.resend({ id: failed?.id ?? '' })).resolves.toMatchObject({
      id: failed?.id,
      status: 'success',
      error: null,
    });
  });

  it('issues a company receipt for a deal company with a known registration number', async () => {
    const { client, paid, phone } = await setUp('org-r5');
    const company = addCompany('org-r5', 'Acme', '1234567');

    const deal = await client.deals.create({
      stageId: paid,
      name: 'B2B',
      companyId: company.id,
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    const [receipt] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(receipt).toMatchObject({
      type: 'B2B_RECEIPT',
      customerTin: '10000000001',
      customerName: 'Acme LLC',
    });
    expect(posApi.puts.at(-1)).toMatchObject({ type: 'B2B_RECEIPT', customerTin: '10000000001' });
    await expect(client.ebarimt.findCompany({ no: '1234567' })).resolves.toEqual({
      tin: '10000000001',
      name: 'Acme LLC',
    });
    await expect(client.ebarimt.findCompany({ no: '7654321' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('replaces the earlier receipt when the deal enters the stage again', async () => {
    const { client, open, paid, phone } = await setUp('org-r7');

    const deal = await client.deals.create({
      stageId: paid,
      name: 'Twice',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    await client.deals.move({ id: deal.id, stageId: open });
    await client.deals.move({ id: deal.id, stageId: paid });

    const { items } = await client.ebarimt.receipts({ contentId: deal.id });
    const [second, first] = items;

    expect(items).toHaveLength(2);
    expect(posApi.puts.at(-1)?.inactiveId).toBe(first?.billId);
    expect(second).toMatchObject({ status: 'success', replacesId: first?.id, inactiveAt: null });
    expect(first?.inactiveAt).not.toBeNull();
  });

  it('leaves out lines in other currencies and the share a no-receipt payment paid', async () => {
    const orgId = 'org-r-noreceipt';
    const { client, pipeline, stages, open, paid, phone } = await setUp(orgId);
    const lens = await addProduct(orgId, { name: 'Lens', price: 5_000, currency: 'USD' });

    addRate(orgId, 'USD', 3450);
    await client.pipelines.update({
      id: pipeline.id,
      name: pipeline.name,
      stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
      paymentTypes: [{ type: 'gift', title: 'Gift card', skipEbarimt: true }],
    });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Phones and a lens',
      lines: [
        { productId: phone.id, quantity: 2 },
        { productId: lens.id, quantity: 1 },
      ],
      payments: { gift: 55_000 },
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    // A quarter of ₮2,200 went on the gift card; the lens is in dollars.
    expect(posApi.puts.at(-1)).toMatchObject({
      totalAmount: 1650,
      receipts: [{ items: [{ name: 'P1 - Phone', qty: 2, totalAmount: 1650 }] }],
      payments: [{ code: 'CASH', paidAmount: 1650 }],
    });
  });
});
