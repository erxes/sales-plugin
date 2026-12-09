import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { addProduct } from '#/test/fake-core.ts';
import {
  addEbarimtConfig,
  addProductGroup,
  groupsDown,
  groupsKept,
  setProductTax,
} from '#/test/fake-ebarimt.ts';
import { startPosApi } from '#/test/fake-posapi.ts';
import { receiptPipeline } from './helpers.ts';

// A deal's receipt is taxed as core's eBarimt taxes its own: the config's VAT and city tax, each
// line's exception by core's product rules, and core's product groups.

const posApi = await startPosApi();
const app = await startApp();

afterAll(async () => {
  app.close();
  await posApi.close();
});

const setUp = (orgId: string) => receiptPipeline(orgId, posApi);

describe('a deal receipt’s taxes', () => {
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

  it('charges no VAT or city tax that core’s config turns off, whatever percent it keeps', async () => {
    const { client, open, paid, phone } = await setUp('org-r8');

    // The organisation's default from now on: a merchant outside VAT and city tax.
    addEbarimtConfig('org-r8', {
      posApiUrl: posApi.url,
      isDefault: true,
      hasVat: false,
      vatPercent: 10,
      hasCityTax: false,
      cityTaxPercent: 2,
    });

    const deal = await client.deals.create({
      stageId: open,
      name: 'Outside VAT',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    await client.deals.move({ id: deal.id, stageId: paid });

    expect((await client.ebarimt.receipts({ contentId: deal.id })).items).toMatchObject([
      { status: 'success', totalAmount: 110_000, totalVat: 0, totalCityTax: 0 },
    ]);
    expect(posApi.puts.at(-1)).toMatchObject({ totalAmount: 1100, totalVAT: 0, totalCityTax: 0 });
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

  it('pairs the first main line that has a sub line, and leaves other lines as they are', async () => {
    const orgId = 'org-r6-order';
    const { client, paid, phone } = await setUp(orgId);
    const cover = await addProduct(orgId, { name: 'Cover', price: 10_000 });
    const charger = await addProduct(orgId, { name: 'Charger', price: 20_000 });

    addProductGroup(orgId, { mainProductId: phone.id, subProductId: cover.id });
    await client.deals.create({
      stageId: paid,
      name: 'Two phones, one cover',
      lines: [
        { productId: phone.id, quantity: 1 },
        { productId: charger.id, quantity: 1 },
        { productId: phone.id, quantity: 2 },
        { productId: cover.id, quantity: 1 },
      ],
    });

    expect(posApi.puts.at(-1)?.receipts[0]?.items).toMatchObject([
      { name: 'P1 - Phone', qty: 1, totalAmount: 1200 },
      { name: 'Charger', qty: 1, totalAmount: 200 },
      { name: 'P1 - Phone', qty: 2, totalAmount: 2200 },
    ]);
  });

  it('keeps the receipt failed, to send again, while core can’t list its groups', async () => {
    const orgId = 'org-r6-groups-down';
    const { client, paid, phone } = await setUp(orgId);

    groupsDown.add(orgId);

    const deal = await client.deals.create({
      stageId: paid,
      name: 'Core restarting',
      lines: [{ productId: phone.id, quantity: 1 }],
    });

    const [failed] = (await client.ebarimt.receipts({ contentId: deal.id })).items;

    expect(failed).toMatchObject({ status: 'failed' });

    groupsDown.delete(orgId);
    await expect(client.ebarimt.resend({ id: failed?.id ?? '' })).resolves.toMatchObject({
      status: 'success',
    });
  });

  it('issues receipts with no pairing while core keeps its groups from plugins', async () => {
    const orgId = 'org-r6-old-core';
    const { client, paid, phone } = await setUp(orgId);
    const cover = await addProduct(orgId, { name: 'Cover', price: 10_000 });

    addProductGroup(orgId, { mainProductId: phone.id, subProductId: cover.id });
    groupsKept.add(orgId);

    const deal = await client.deals.create({
      stageId: paid,
      name: 'Before core shares its groups',
      lines: [
        { productId: phone.id, quantity: 1 },
        { productId: cover.id, quantity: 1 },
      ],
    });

    // Groups only shape the receipt: it goes out, each product on its own line.
    expect((await client.ebarimt.receipts({ contentId: deal.id })).items).toMatchObject([
      { status: 'success', totalAmount: 120_000 },
    ]);
    expect(posApi.puts.at(-1)?.receipts[0]?.items).toMatchObject([
      { name: 'P1 - Phone', qty: 1, totalAmount: 1100 },
      { name: 'Cover', qty: 1, totalAmount: 100 },
    ]);
  });
});
