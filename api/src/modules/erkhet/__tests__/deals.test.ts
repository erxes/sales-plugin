import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { addCompany, addCustomer, addProduct, addUser } from '#/test/fake-core.ts';
import { addEbarimtConfig, setProductTax } from '#/test/fake-ebarimt.ts';
import { startErkhet } from '#/test/fake-erkhet.ts';
import { connect, orderInfo, runErkhetJobs } from './helpers.ts';

// Core signs jobs; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const erkhet = await startErkhet();
const app = await startApp();

afterAll(async () => {
  app.close();
  await erkhet.close();
});

/** Erkhet on, a pipeline whose stages sell, move stock and return, and a coded product. */
const setUp = async (orgId: string) => {
  const client = await connect(orgId, erkhet);
  const { pipeline, stages } = await pipelineWith(client, ['New', 'Sold', 'Moved', 'Returned']);
  const [open, sold, moved, returned] = stages.map((stage) => stage.id ?? '');

  await client.pipelines.update({
    id: pipeline.id,
    name: pipeline.name,
    stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
    paymentTypes: [{ type: 'card', title: 'Card' }],
  });

  await client.erkhet.saveStageConfig({
    stageId: sold ?? '',
    kind: 'sale',
    title: 'Sale',
    payFields: { card: 'cardAmount' },
    responseField: 'erkhetAnswer',
  });

  const phone = await addProduct(orgId, { name: 'Phone', price: 110_000, code: 'P1' });

  return {
    client,
    phone,
    open: open ?? '',
    sold: sold ?? '',
    moved: moved ?? '',
    returned: returned ?? '',
  };
};

describe('erkhet for deals', () => {
  it('sends a sale once when a deal enters a sale stage', async () => {
    const orgId = 'org-ed1';
    const { client, phone, open, sold } = await setUp(orgId);
    const company = addCompany(orgId, 'Acme', '1234567');
    const before = erkhet.received.length;

    addUser(orgId, 'seller', 'seller@shop.mn');

    const deal = await client.deals.create({
      stageId: open,
      name: 'Phone sale',
      companyId: company.id,
      assignedUserIds: ['seller'],
      payments: { cash: 100_000, card: 50_000 },
      lines: [
        { productId: phone.id, quantity: 2, manualDiscount: 10_000, assignedUserId: 'seller' },
      ],
    });

    expect(erkhet.received.length).toBe(before);

    await client.deals.move({ id: deal.id, stageId: sold });
    // Moving within the stage sends nothing new.
    await client.deals.move({ id: deal.id, stageId: sold });

    expect(erkhet.received.length).toBe(before + 1);

    const sent = erkhet.received.at(-1);

    expect(sent?.action).toBe('get-response-send-order-info');
    expect(sent?.payload).toMatchObject({
      apiKey: 'key',
      apiSecret: 'secret',
      token: 'token',
      userEmail: 'books@shop.mn',
    });
    // 2 × ₮1,100 − ₮100 = ₮2,100: cash ₮1,000, card ₮500, the rest owed.
    expect(orderInfo(sent?.payload ?? {})).toMatchObject({
      orderId: deal.id,
      description: 'Phone sale',
      billType: 3,
      customerCode: '1234567',
      workerEmail: 'seller@shop.mn',
      // Erkhet's settings charge neither, and no line has an eBarimt tax of its own.
      hasVat: false,
      hasCitytax: false,
      details: [
        {
          count: 2,
          amount: 2100,
          discount: 100,
          inventoryCode: 'P1',
          workerEmail: 'seller@shop.mn',
        },
      ],
      cashAmount: 1000,
      cardAmount: 500,
      debtAmount: 600,
    });

    const { items } = await client.erkhet.syncLogs({ contentId: deal.id });

    expect(items).toMatchObject([
      {
        contentType: 'deal',
        status: 'success',
        stageId: sold,
        action: 'get-response-send-order-info',
      },
    ]);
    // The credentials never land in the log.
    expect(JSON.stringify(items[0]?.request)).not.toContain('secret');
    await expect(clientAs('org-ed1-other').erkhet.syncLogs({})).resolves.toMatchObject({
      items: [],
      totalCount: 0,
    });
    await expect(client.erkhet.syncLogs({ contentId: deal.id })).resolves.toMatchObject({
      totalCount: 1,
    });
  });

  it('sends each line with the tax core’s eBarimt gives it, and keeps that on the deal', async () => {
    const orgId = 'org-ed-tax';
    const { client, phone, open, sold } = await setUp(orgId);
    const book = await addProduct(orgId, { name: 'Book', price: 50_000, code: 'B1' });
    const config = addEbarimtConfig(orgId, { posApiUrl: 'http://pos.test' });
    const bookTax = { taxType: 'VAT_FREE' as const, taxCode: '305', ctaxPercent: null };
    const phoneTax = { taxType: null, taxCode: null, ctaxPercent: 2 };

    setProductTax(orgId, book.id, bookTax);
    setProductTax(orgId, phone.id, phoneTax);

    const deal = await client.deals.create({
      stageId: open,
      name: 'Phone and a book',
      lines: [
        { productId: phone.id, quantity: 1 },
        { productId: book.id, quantity: 1 },
      ],
    });

    await client.deals.move({ id: deal.id, stageId: sold });

    // A VAT-free line takes its type and code, a city-taxed one its percent.
    expect(orderInfo(erkhet.received.at(-1)?.payload ?? {})).toMatchObject({
      hasVat: true,
      hasCitytax: true,
      details: [
        { inventoryCode: 'P1', taxRule: { citytaxPercent: 2 } },
        { inventoryCode: 'B1', taxRule: { taxType: 'VAT_FREE', taxCode: '305' } },
      ],
    });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      taxInfo: { ebarimtId: config.id, hasVat: true, vatPercent: 10 },
      lines: [{ taxInfo: phoneTax }, { taxInfo: bookTax }],
    });
  });

  it('keeps a refusal on the log and the deal, and sends it again on retry', async () => {
    const orgId = 'org-ed2';
    const { client, phone, sold } = await setUp(orgId);
    const customer = addCustomer(orgId, { firstName: 'Bold', code: 'CUS-1' });

    erkhet.control.refuse = 'Inventory P1 not found';

    const deal = await client.deals.create({
      stageId: sold,
      name: 'Created sold',
      customerId: customer.id,
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    erkhet.control.refuse = null;

    const [failed] = (await client.erkhet.syncLogs({ contentId: deal.id })).items;

    expect(failed).toMatchObject({ status: 'failed', error: 'Inventory P1 not found' });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      properties: { erkhetAnswer: 'Inventory P1 not found' },
    });

    // A refusal is the member's to fix: core's job does not send it again.
    const before = erkhet.received.length;

    expect(await runErkhetJobs(app, orgId)).toEqual([204]);
    expect(erkhet.received.length).toBe(before);

    const retried = await client.erkhet.retry({ id: failed?.id ?? '' });

    expect(retried).toMatchObject({ status: 'success', error: null });
    expect(orderInfo(erkhet.received.at(-1)?.payload ?? {})).toMatchObject({
      billType: 1,
      customerCode: 'CUS-1',
      debtAmount: 1100,
    });
    await expect(client.erkhet.retry({ id: failed?.id ?? '' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('sends again through core’s job while Erkhet is down', async () => {
    const orgId = 'org-ed3';
    const { client, phone, open, sold } = await setUp(orgId);

    const deal = await client.deals.create({
      stageId: open,
      name: 'Down',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    erkhet.control.down = true;
    await client.deals.move({ id: deal.id, stageId: sold });

    await expect(client.erkhet.syncLogs({ contentId: deal.id })).resolves.toMatchObject({
      items: [{ status: 'failed', response: null }],
    });
    expect(await runErkhetJobs(app, orgId)).toEqual([500]);

    erkhet.control.down = false;

    expect(await runErkhetJobs(app, orgId)).toEqual([204]);
    await expect(client.erkhet.syncLogs({ contentId: deal.id })).resolves.toMatchObject({
      items: [{ status: 'success' }],
    });
  });

  it('moves stock and returns sales as their stages say', async () => {
    const orgId = 'org-ed4';
    const { client, phone, open, moved, returned } = await setUp(orgId);
    const shop = await unitIn(orgId, { kind: 'branch', name: 'Shop', code: 'SH' });
    const sales = await unitIn(orgId, { kind: 'department', name: 'Sales', code: 'SL' });

    await client.erkhet.saveStageConfig({
      stageId: moved,
      kind: 'move',
      title: 'Move',
      dateKind: 'created',
      moveRules: [
        {
          branchId: shop.id,
          departmentId: sales.id,
          account: '1201',
          location: '01',
          moveAccount: '1202',
          moveLocation: '02',
        },
      ],
    });
    await client.erkhet.saveStageConfig({
      stageId: returned,
      kind: 'return',
      title: 'Return',
      returnKind: 'full',
    });
    await client.erkhet.saveSettings({
      url: erkhet.url,
      apiKey: 'key',
      userEmail: 'books@shop.mn',
      defaultCustomer: 'WALK-IN',
    });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Stock move',
      lines: [{ productId: phone.id, quantity: 3, branchId: shop.id, departmentId: sales.id }],
    });

    await client.deals.move({ id: deal.id, stageId: moved });

    const move = erkhet.received.at(-1);

    expect(move?.action).toBe('get-response-inv-movement-info');
    expect(orderInfo(move?.payload ?? {})).toMatchObject({
      orderId: deal.id,
      customerCode: 'WALK-IN',
      checkDate: false,
      details: [{ count: 3, amount: 3300, inventoryCode: 'P1', otherCode: 'SH_SL' }],
    });
    expect(move?.payload.config).toMatchObject({
      defaultCustomer: 'WALK-IN',
      catAccLocMap: [{ mainAccount: '1201', moveLocation: '02', otherCode: 'SH_SL' }],
    });

    await client.deals.move({ id: deal.id, stageId: returned });

    const back = erkhet.received.at(-1);

    expect(back?.action).toBe('get-response-return-order');
    expect(orderInfo(back?.payload ?? {})).toMatchObject({
      orderId: deal.id,
      returnKind: 'full',
      defaultPay: 'debtAmount',
    });
  });

  it('sends chosen deals as a stage would, and asks Erkhet what it has', async () => {
    const orgId = 'org-ed5';
    const { client, phone, open, sold } = await setUp(orgId);

    const deal = await client.deals.create({
      stageId: open,
      name: 'Later',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    const other = await client.deals.create({ stageId: open, name: 'Never' });

    await expect(client.erkhet.checkSynced({ ids: [deal.id] })).resolves.toEqual([
      { id: deal.id, synced: false, date: null, billNumber: null, customer: null },
    ]);

    await expect(client.erkhet.syncDeals({ dealIds: [deal.id, other.id] })).resolves.toEqual({
      success: [],
      failed: [],
      skipped: [deal.id, other.id],
    });

    await expect(client.erkhet.syncDeals({ dealIds: [deal.id], stageId: sold })).resolves.toEqual({
      success: [deal.id],
      failed: [],
      skipped: [],
    });

    await expect(client.erkhet.checkSynced({ ids: [deal.id] })).resolves.toMatchObject([
      { id: deal.id, synced: true, date: '2026-11-16' },
    ]);
  });
});
