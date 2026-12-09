import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import { addCompany, addProduct } from '#/test/fake-core.ts';
import { addEbarimtConfig, addProductGroup, setProductTax } from '#/test/fake-ebarimt.ts';
import { addRate } from '#/test/fake-rates.ts';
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

// A second merchant's PosAPI, for a pipeline or stage that picks another eBarimt config.
const branchApi = await startPosApi();
const app = await startApp();

afterAll(async () => {
  app.close();
  await posApi.close();
  await branchApi.close();
});

/** eBarimt on, a pipeline whose Paid stage issues receipts and Returned stage returns them. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['New', 'Paid', 'Returned']);
  const [open, paid, returned] = stages.map((stage) => stage.id);

  addEbarimtConfig(orgId, { posApiUrl: posApi.url });
  await client.ebarimt.saveSettings({ checkTaxpayerUrl: posApi.checkTaxpayerUrl });
  await client.ebarimt.saveStageConfig({ stageId: paid ?? '', kind: 'put', title: 'Paid' });
  await client.ebarimt.saveStageConfig({
    stageId: returned ?? '',
    kind: 'return',
    title: 'Returned',
  });

  const phone = await addProduct(orgId, { name: 'Phone', price: 110_000, code: 'P1' });

  return {
    client,
    pipeline,
    stages,
    open: open ?? '',
    paid: paid ?? '',
    returned: returned ?? '',
    phone,
  };
};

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

  it('taxes each line as core’s eBarimt product rules say, and keeps the tax on the deal', async () => {
    const { client, open, paid, phone } = await setUp('org-r3');
    const book = await addProduct('org-r3', { name: 'Book', price: 50_000 });
    const bookTax = { taxType: 'VAT_FREE' as const, taxCode: '305', ctaxPercent: null };
    const phoneTax = { taxType: null, taxCode: null, ctaxPercent: 2 };

    // Core's rules: books VAT-free, and phones a city tax of their own on a config without one.
    setProductTax('org-r3', book.id, bookTax);
    setProductTax('org-r3', phone.id, phoneTax);

    const deal = await client.deals.create({
      stageId: open,
      name: 'Mixed',
      lines: [
        { productId: phone.id, quantity: 1 },
        { productId: book.id, quantity: 1 },
      ],
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    const [receipt] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    // 110,000 with 10% VAT and 2% city tax inside: 110,000 × 10 / 112 and × 2 / 112.
    expect(receipt).toMatchObject({
      totalAmount: 160_000,
      totalVat: 9821,
      totalCityTax: 1964,
    });
    expect(posApi.puts.at(-1)?.receipts).toMatchObject([
      { taxType: 'VAT_ABLE', totalVAT: 98.21 },
      { taxType: 'VAT_FREE', totalVAT: 0, items: [{ name: 'Book', taxProductCode: '305' }] },
    ]);

    // The deal keeps its config's tax, and each line only how it differs.
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      taxInfo: { hasVat: true, vatPercent: 10, hasCtax: false, ctaxPercent: 0 },
      lines: [{ taxInfo: phoneTax }, { taxInfo: bookTax }],
    });
  });

  it('charges no VAT on a config that charges none, whatever its percent', async () => {
    const { client, open, paid, phone } = await setUp('org-r3-novat');

    addEbarimtConfig('org-r3-novat', {
      posApiUrl: posApi.url,
      isDefault: true,
      hasVat: false,
      vatPercent: 10,
    });

    const deal = await client.deals.create({
      stageId: open,
      name: 'No VAT',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    expect((await client.ebarimt.receipts({ contentId: deal.id })).items).toMatchObject([
      { status: 'success', totalAmount: 110_000, totalVat: 0 },
    ]);
    expect(posApi.puts.at(-1)).toMatchObject({ totalVAT: 0, receipts: [{ totalVAT: 0 }] });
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

  it('sells a core product group as one line, when both are taxed alike', async () => {
    const { client, paid, phone } = await setUp('org-r6');
    const cover = await addProduct('org-r6', { name: 'Cover', price: 10_000 });

    const bundle = {
      stageId: paid,
      name: 'Bundle',
      lines: [
        { productId: phone.id, quantity: 1 },
        { productId: cover.id, quantity: 2 },
      ],
    };

    addProductGroup('org-r6', { mainProductId: phone.id, subProductId: cover.id });
    await client.deals.create(bundle);

    // The pair takes the phone's place; the cover left over keeps its own line.
    expect(posApi.puts.at(-1)?.receipts[0]?.items).toMatchObject([
      { name: 'P1 - Phone', qty: 1, totalAmount: 1200 },
      { name: 'Cover', qty: 1, totalAmount: 100 },
    ]);

    // A VAT-free cover would go on the phone's VAT: it keeps its own line and tax.
    setProductTax('org-r6', cover.id, { taxType: 'VAT_FREE', taxCode: '305', ctaxPercent: null });
    await client.deals.create(bundle);

    expect(posApi.puts.at(-1)?.receipts).toMatchObject([
      { taxType: 'VAT_ABLE', items: [{ name: 'P1 - Phone', qty: 1, totalAmount: 1100 }] },
      { taxType: 'VAT_FREE', items: [{ name: 'Cover', qty: 2, totalAmount: 200 }] },
    ]);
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
