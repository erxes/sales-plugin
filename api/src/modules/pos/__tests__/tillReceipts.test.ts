import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { ClientConfig } from '#/modules/pos/client/contract.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { addEbarimtConfig, addProductGroup, setProductTax } from '#/test/fake-ebarimt.ts';
import { startPosApi } from '#/test/fake-posapi.ts';

// A POS hub issues its receipts at the shop's PosAPI and pushes them with the order: sales keeps
// them and sends nothing to PosAPI for that order.

const posApi = await startPosApi();
const app = await startApp();

afterAll(async () => {
  app.close();
  await posApi.close();
});

const Saved = z.object({
  orders: z.array(z.object({ clientId: z.string(), id: z.string().optional() }).loose()),
});

const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const config = addEbarimtConfig(orgId, { posApiUrl: posApi.url });
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_500 });
  const { id: posId, token } = await client.pos.create({ name: 'Till', issueEbarimt: true });

  return { client, posId, token, tea, ebarimtId: config.id };
};

const issued = (ebarimtId: string) => ({
  id: 'till-r1',
  kind: 'put',
  status: 'success',
  ebarimtId,
  type: 'B2C_RECEIPT',
  totalAmount: 11_000,
  totalVat: 1000,
  totalCityTax: 0,
  billId: 'till-bill-1',
  billDate: '2026-11-14 10:00:00',
  lottery: 'AB 12345678',
  qrData: 'qr-till',
  error: null,
  inactiveAt: null,
  request: { totalAmount: 110 },
  response: { status: 'SUCCESS' },
});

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

describe('receipts a till pushes with its orders', () => {
  it('get core’s eBarimt tax of what the till sells, and its groups, in the config', async () => {
    const { client, posId, token, tea, ebarimtId } = await setUp('org-tr0');
    const cake = await addProduct('org-tr0', { name: 'Cake', price: 9_000 });
    const juice = await addProduct('org-tr0', { name: 'Juice', price: 4_000 });
    const elsewhere = await addProduct('org-tr0', { name: 'Not on the menu', price: 1_000 });
    const teaTax = { taxType: 'VAT_FREE' as const, taxCode: '305', ctaxPercent: null };
    const juiceTax = { taxType: null, taxCode: null, ctaxPercent: 1 };

    await client.pos.setProductGroups({
      posId,
      groups: [{ name: 'Menu', productIds: [tea.id, cake.id, juice.id] }],
    });
    setProductTax('org-tr0', tea.id, teaTax);
    setProductTax('org-tr0', juice.id, juiceTax);
    setProductTax('org-tr0', elsewhere.id, teaTax);
    addProductGroup('org-tr0', { mainProductId: cake.id, subProductId: tea.id });
    addProductGroup('org-tr0', { mainProductId: elsewhere.id, subProductId: tea.id });

    const config = ClientConfig.parse((await app.callPos(token, '/config')).json);

    // Only the menu's products, and only those taxed otherwise than the config.
    expect(config.receiptTax).toEqual({
      taxInfo: { ebarimtId, hasVat: true, vatPercent: 10, hasCtax: false, ctaxPercent: 0 },
      products: { [tea.id]: teaTax, [juice.id]: juiceTax },
      groups: [{ mainProductId: cake.id, subProductId: tea.id }],
    });

    // Hubs before `receiptTax` get the same as rules, one for each product taxed otherwise.
    const covering = {
      categoryIds: [],
      excludeProductIds: [],
      excludeCategoryIds: [],
      stageIds: [],
    };

    expect(config.receiptRules).toEqual({
      rules: [
        {
          ...covering,
          kind: 'vat',
          productIds: [tea.id],
          taxType: 'VAT_FREE',
          taxCode: '305',
          taxPercent: null,
        },
        {
          ...covering,
          kind: 'ctax',
          productIds: [juice.id],
          taxType: null,
          taxCode: null,
          taxPercent: 1,
        },
      ],
      groups: [{ mainProductId: cake.id, subProductId: tea.id }],
    });
    expect(config.ebarimt).toMatchObject({ vatPercent: 10, cityTaxPercent: 0 });
  });

  it('tells hubs before `receiptTax` the percents their config charges, not the ones it keeps', async () => {
    const orgId = 'org-tr-novat';
    const { token } = await setUp(orgId);

    // Off is no such tax, whatever percent the config still holds.
    addEbarimtConfig(orgId, {
      posApiUrl: posApi.url,
      isDefault: true,
      hasVat: false,
      vatPercent: 10,
      hasCityTax: true,
      cityTaxPercent: 1,
    });

    const config = ClientConfig.parse((await app.callPos(token, '/config')).json);

    expect(config.receiptTax?.taxInfo).toMatchObject({
      hasVat: false,
      vatPercent: 0,
      hasCtax: true,
      ctaxPercent: 1,
    });
    expect(config.ebarimt).toMatchObject({ vatPercent: 0, cityTaxPercent: 1 });
  });

  it('asks core about a menu of any size, a call’s worth of products at a time', async () => {
    const orgId = 'org-tr-big';
    const { client, posId, token } = await setUp(orgId);
    const shelf = await addCategory(orgId, 'Shelf');

    const products = await Promise.all(
      Array.from({ length: 2001 }, (_, index) =>
        addProduct(orgId, { name: `Item ${String(index)}`, categoryId: shelf.id, price: 100 }),
      ),
    );

    const last = products.at(-1)?.id ?? '';
    const exempt = { taxType: 'VAT_FREE' as const, taxCode: '305', ctaxPercent: null };

    setProductTax(orgId, last, exempt);
    await client.pos.setProductGroups({
      posId,
      groups: [{ name: 'All', categoryIds: [shelf.id] }],
    });

    const config = ClientConfig.parse((await app.callPos(token, '/config')).json);

    expect(config.receiptTax?.products).toEqual({ [last]: exempt });
  });

  it('keeps the tax the till sold an order with, on the order and its lines', async () => {
    const { client, token, tea } = await setUp('org-tr-tax');

    const taxInfo = {
      ebarimtId: 'cfg-1',
      hasVat: true,
      vatPercent: 10,
      hasCtax: false,
      ctaxPercent: 0,
    };

    const lineTax = { taxType: 'VAT_FREE', taxCode: '305', ctaxPercent: null };

    await app.callPos(token, '/orders', {
      orders: [
        paidOrder(tea.id, {
          taxInfo,
          lines: [
            { productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_500, taxInfo: lineTax },
          ],
        }),
      ],
    });

    const [order] = (await client.posOrders.list({})).items;

    await expect(client.posOrders.get({ id: order?.id ?? '' })).resolves.toMatchObject({
      taxInfo,
      lines: [{ taxInfo: lineTax }],
    });
  });

  it('keeps them as the till’s, sends none to PosAPI, and a resend changes nothing', async () => {
    const { client, token, tea, ebarimtId } = await setUp('org-tr1');
    const puts = posApi.puts.length;
    const order = paidOrder(tea.id, { receipts: [issued(ebarimtId)] });

    const first = Saved.parse((await app.callPos(token, '/orders', { orders: [order] })).json);

    await app.callPos(token, '/orders', { orders: [order] });

    expect(posApi.puts.length).toBe(puts);

    const { items } = await client.ebarimt.receipts({ contentType: 'pos_order' });

    expect(items).toMatchObject([
      {
        issuer: 'till',
        kind: 'put',
        status: 'success',
        ebarimtId,
        contentId: first.orders[0]?.id,
        number: 'N-o1',
        billId: 'till-bill-1',
        lottery: 'AB 12345678',
        totalAmount: 11_000,
      },
    ]);

    const issuedEvents = (await eventsOf('org-tr1')).filter(
      (event) => event.type === 'sales.ebarimt.issued',
    );

    expect(issuedEvents).toHaveLength(1);
    expect(issuedEvents[0]?.payload).toMatchObject({ billId: 'till-bill-1', totalAmount: 11_000 });
  });

  it('takes a failed receipt the till sent again later, and its return', async () => {
    const { client, token, tea, ebarimtId } = await setUp('org-tr2');
    const failed = { ...issued(ebarimtId), status: 'failed', billId: null, error: 'PosAPI down' };

    await app.callPos(token, '/orders', {
      orders: [paidOrder(tea.id, { receipts: [failed] })],
    });

    await expect(client.ebarimt.receipts({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [{ status: 'failed', error: 'PosAPI down' }],
    });

    await app.callPos(token, '/orders', {
      orders: [
        paidOrder(tea.id, {
          status: 'return',
          returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
          receipts: [
            { ...issued(ebarimtId), inactiveAt: '2026-11-14T03:00:00Z' },
            {
              id: 'till-r2',
              kind: 'return',
              status: 'success',
              returnOfId: 'till-r1',
              ebarimtId,
              billId: 'till-bill-1',
              billDate: '2026-11-14 10:00:00',
              totalAmount: 11_000,
            },
          ],
        }),
      ],
    });

    const { items } = await client.ebarimt.receipts({ contentType: 'pos_order' });
    const original = items.find((receipt) => receipt.kind === 'put');

    expect(original).toMatchObject({ status: 'success', billId: 'till-bill-1', error: null });
    expect(original?.inactiveAt).toBeInstanceOf(Date);
    await expect(client.ebarimt.receipt({ id: original?.id ?? '' })).resolves.toMatchObject({
      returns: [{ kind: 'return', status: 'success', issuer: 'till' }],
    });
    expect(posApi.returns.filter((bill) => bill.id === 'till-bill-1')).toEqual([]);
  });

  it('leaves sending again and returning a till’s receipt to the till', async () => {
    const { client, token, tea, ebarimtId } = await setUp('org-tr3');

    await app.callPos(token, '/orders', {
      orders: [
        paidOrder(tea.id, { receipts: [issued(ebarimtId)] }),
        paidOrder(tea.id, {
          id: 'o2',
          number: 'N-o2',
          receipts: [{ ...issued(ebarimtId), id: 'till-r9', status: 'failed', billId: null }],
        }),
      ],
    });

    const { items } = await client.ebarimt.receipts({ contentType: 'pos_order' });
    const sent = items.find((receipt) => receipt.status === 'success');
    const failed = items.find((receipt) => receipt.status === 'failed');

    await expect(client.ebarimt.returnReceipt({ id: sent?.id ?? '' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(client.ebarimt.resend({ id: failed?.id ?? '' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('issues nothing in sales for a till that pushed no receipts yet', async () => {
    const { client, token, tea } = await setUp('org-tr4');
    const puts = posApi.puts.length;

    await app.callPos(token, '/orders', { orders: [paidOrder(tea.id, { receipts: [] })] });

    expect(posApi.puts.length).toBe(puts);
    await expect(client.ebarimt.receipts({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [],
    });
  });
});
