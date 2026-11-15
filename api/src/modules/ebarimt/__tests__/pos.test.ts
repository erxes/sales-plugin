import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs, listFilter } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { startPosApi } from '#/test/fake-posapi.ts';

const posApi = await startPosApi();
const app = await startApp();

afterAll(async () => {
  app.close();
  await posApi.close();
});

/** eBarimt on for the organisation, a POS and one product. */
const setUp = async (orgId: string, issueEbarimt: boolean) => {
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
  const { id: posId, token } = await client.pos.create({ name: 'Till', issueEbarimt });

  return { client, posId, token, tea };
};

const paidOrder = (id: string, productId: string, fields: Record<string, unknown> = {}) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-14T02:00:00Z',
  paidAt: '2026-11-14T02:05:00Z',
  status: 'complete',
  cashAmount: 11_000,
  lines: [{ productId, name: 'Tea', quantity: 2, unitPrice: 5_500 }],
  ...fields,
});

describe('ebarimt for POS orders', () => {
  it('issues a receipt once when an order is paid, and returns it when the order is', async () => {
    const { client, token, tea } = await setUp('org-e1', true);
    const before = posApi.puts.length;
    const order = paidOrder('o1', tea.id);

    await app.callPos(token, '/orders', { orders: [order] });
    // The till pushing the same paid order again issues nothing new.
    await app.callPos(token, '/orders', { orders: [order] });

    const { items } = await client.ebarimt.receipts({ contentType: 'pos_order' });

    expect(items).toMatchObject([
      { kind: 'put', status: 'success', type: 'B2C_RECEIPT', totalAmount: 11_000, number: 'N-o1' },
    ]);
    expect(posApi.puts.length).toBe(before + 1);
    expect(posApi.puts.at(-1)).toMatchObject({ payments: [{ code: 'CASH', paidAmount: 110 }] });

    await app.callPos(token, '/orders', {
      orders: [
        {
          ...order,
          status: 'return',
          returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
        },
      ],
    });

    expect(posApi.returns.at(-1)).toMatchObject({ id: items[0]?.billId });
    await expect(client.ebarimt.receipt({ id: items[0]?.id ?? '' })).resolves.toMatchObject({
      returns: [{ kind: 'return', status: 'success' }],
    });
  });

  it('bills the company the till asked for', async () => {
    const { client, token, tea } = await setUp('org-e2', true);

    await app.callPos(token, '/orders', {
      orders: [paidOrder('o2', tea.id, { billTo: { type: 'company', regNo: '1234567' } })],
    });

    await expect(client.ebarimt.receipts({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [{ type: 'B2B_RECEIPT', customerTin: '10000000001', status: 'success' }],
    });

    // The filter bar's conditions: the type and the status.
    const byType = (type: string) =>
      client.ebarimt.receipts({
        filter: listFilter([
          { path: 'subject.type', op: 'in', value: [type] },
          { path: 'subject.status', op: 'eq', value: 'success' },
        ]),
      });

    await expect(byType('B2B_RECEIPT')).resolves.toMatchObject({
      items: [{ type: 'B2B_RECEIPT' }],
    });
    await expect(byType('B2C_RECEIPT')).resolves.toMatchObject({ items: [] });
  });

  it('issues nothing for a POS that does not issue receipts', async () => {
    const { client, token, tea } = await setUp('org-e3', false);
    const before = posApi.puts.length;

    await app.callPos(token, '/orders', { orders: [paidOrder('o3', tea.id)] });

    await expect(client.ebarimt.receipts({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [],
    });
    expect(posApi.puts.length).toBe(before);
  });
});
