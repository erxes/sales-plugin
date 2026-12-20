import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCompany, addCustomer, addProduct, addUser, editCustomer } from '#/test/fake-core.ts';
import { startErkhet } from '#/test/fake-erkhet.ts';
import { coreStock, setCoreStock } from '#/test/fake-stock.ts';
import { connect, deliverEvent, orderInfo } from './helpers.ts';

// Core signs events; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return sdk.DeliveredEvent.parse(JSON.parse(body));
    },
  };
});

const erkhet = await startErkhet();
const app = await startApp();

afterAll(async () => {
  app.close();
  await erkhet.close();
});

const paidOrder = (id: string, productId: string, fields: Record<string, unknown> = {}) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-14T02:00:00Z',
  paidAt: '2026-11-14T02:05:00Z',
  status: 'complete',
  userId: 'cashier',
  cashAmount: 6_000,
  paidAmounts: [{ type: 'qpay', amount: 5_000 }],
  lines: [{ productId, name: 'Tea', quantity: 2, unitPrice: 5_500 }],
  ...fields,
});

describe('erkhet for POS orders', () => {
  it('sends a paid order once, and its return once returned', async () => {
    const orgId = 'org-ep1';
    const client = await connect(orgId, erkhet);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1' });
    const { id: posId, token } = await client.pos.create({ name: 'Till' });

    addUser(orgId, 'cashier', 'cashier@shop.mn');
    await client.erkhet.savePosConfig({
      posId,
      payFields: { qpay: 'mobileAmount' },
      account: '1201',
      location: '01',
    });

    const before = erkhet.received.length;
    const order = paidOrder('p1', tea.id, { billTo: { type: 'company', regNo: '1234567' } });

    await app.callPos(token, '/orders', { orders: [order] });
    await app.callPos(token, '/orders', { orders: [order] });

    expect(erkhet.received.length).toBe(before + 1);
    expect(orderInfo(erkhet.received.at(-1)?.payload ?? {})).toMatchObject({
      number: 'N-p1',
      description: 'Till',
      date: '2026-11-14',
      billType: 3,
      customerCode: '1234567',
      workerEmail: 'cashier@shop.mn',
      details: [{ count: 2, amount: 110, inventoryCode: 'T1' }],
      cashAmount: 60,
      mobileAmount: 50,
    });

    await app.callPos(token, '/orders', {
      orders: [
        {
          ...order,
          status: 'return',
          returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
        },
      ],
    });

    const back = erkhet.received.at(-1);

    expect(back?.action).toBe('get-response-return-order');
    expect(orderInfo(back?.payload ?? {})).toMatchObject({
      returnKind: 'hard',
      date: '2026-11-14',
    });
    await expect(client.erkhet.syncLogs({ contentType: 'pos_order' })).resolves.toMatchObject({
      items: [{ status: 'success', action: 'get-response-return-order' }, { status: 'success' }],
    });
    // The count is of every match, past the page: the filter bar shows it.
    await expect(
      client.erkhet.syncLogs({ contentType: 'pos_order', limit: 1 }),
    ).resolves.toMatchObject({ items: [{ action: 'get-response-return-order' }], totalCount: 2 });
  });

  it('sends nothing for a POS without an Erkhet config', async () => {
    const orgId = 'org-ep2';
    const client = await connect(orgId, erkhet);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1' });
    const { token } = await client.pos.create({ name: 'Bar' });
    const before = erkhet.received.length;

    await app.callPos(token, '/orders', { orders: [paidOrder('p2', tea.id)] });

    expect(erkhet.received.length).toBe(before);
    await expect(client.erkhet.syncLogs({})).resolves.toMatchObject({ items: [] });
  });

  it('counts stock where the POS sells from', async () => {
    const orgId = 'org-ep3';
    const client = await connect(orgId, erkhet);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1' });
    const bun = await addProduct(orgId, { name: 'Bun', price: 2_000 });
    const { id: posId } = await client.pos.create({ name: 'Till' });

    await client.erkhet.savePosConfig({ posId, account: '1201', location: '01,02' });
    erkhet.stock['1201'] = { '01': { T1: 4 }, '02': { T1: 1.5 } };

    await expect(
      client.erkhet.remainders({ productIds: [tea.id, bun.id], posId }),
    ).resolves.toEqual([
      {
        productId: tea.id,
        code: 'T1',
        remainder: 5.5,
        remainders: [
          { account: '1201', location: '01', remainder: 4 },
          { account: '1201', location: '02', remainder: 1.5 },
        ],
      },
      { productId: bun.id, code: null, remainder: 0, remainders: [] },
    ]);
    await expect(clientAs(orgId).erkhet.remainders({ productIds: [tea.id] })).rejects.toMatchObject(
      {
        code: 'BAD_REQUEST',
      },
    );
  });
});

describe('erkhet stock for the POS client', () => {
  it('answers the till’s POS token with the stock in its account and location', async () => {
    const orgId = 'org-ep4';
    const client = await connect(orgId, erkhet);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T2' });
    const { id: posId, token } = await client.pos.create({ name: 'Till' });

    await client.erkhet.savePosConfig({ posId, account: '1301', location: '01' });
    erkhet.stock['1301'] = { '01': { T2: 7 } };

    await expect(app.callPos(token, '/remainders', { productIds: [tea.id] })).resolves.toEqual({
      status: 200,
      json: {
        remainders: [
          {
            productId: tea.id,
            code: 'T2',
            remainder: 7,
            remainders: [{ account: '1301', location: '01', remainder: 7 }],
          },
        ],
      },
    });
  });

  it('reads core’s stock when the POS has no Erkhet account and location', async () => {
    const orgId = 'org-ep5';
    const client = await connect(orgId, erkhet);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T3' });
    const { id: posId, token } = await client.pos.create({ name: 'Till' });

    await client.erkhet.savePosConfig({ posId });
    erkhet.stock['1301'] = { '01': { T3: 7 } };
    setCoreStock(orgId, tea.id, {}, 3);

    // The organisation's only POS sells from the empty place: no branch, no department.
    await expect(app.callPos(token, '/remainders', { productIds: [tea.id] })).resolves.toEqual({
      status: 200,
      json: { remainders: [{ productId: tea.id, remainder: 3, remainders: [] }] },
    });
  });
});

describe('a POS sale counted once, in Erkhet or in core', () => {
  it('moves no core stock for a POS whose stock Erkhet counts, and core’s for one it doesn’t', async () => {
    const orgId = 'org-ep6';
    const client = await connect(orgId, erkhet);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T4' });
    const erkhetTill = await client.pos.create({ name: 'Erkhet till', saveRemainder: true });
    const coreTill = await client.pos.create({ name: 'Core till', saveRemainder: true });

    await client.erkhet.savePosConfig({ posId: erkhetTill.id, account: '1301', location: '01' });
    await client.erkhet.savePosConfig({ posId: coreTill.id });
    setCoreStock(orgId, tea.id, {}, 5);

    await app.callPos(erkhetTill.token, '/orders', { orders: [paidOrder('a', tea.id)] });
    expect(coreStock(orgId, tea.id)).toBe(5);

    await app.callPos(coreTill.token, '/orders', { orders: [paidOrder('b', tea.id)] });
    expect(coreStock(orgId, tea.id)).toBe(3);

    // Erkhet counting the till's stock from now on leaves the sale core counted in core.
    await client.erkhet.savePosConfig({ posId: coreTill.id, account: '1301', location: '01' });
    await app.callPos(coreTill.token, '/orders', {
      orders: [
        {
          ...paidOrder('b', tea.id),
          status: 'return',
          returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
        },
      ],
    });
    expect(coreStock(orgId, tea.id)).toBe(5);
  });
});

describe('erkhet for core’s catalog', () => {
  it('copies products, customers and companies with a code, once per event', async () => {
    const orgId = 'org-ec1';
    const client = await connect(orgId, erkhet);
    const before = erkhet.received.length;

    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1', unit: 'pcs' });
    const noCode = await addProduct(orgId, { name: 'Loose' });

    expect(
      (await deliverEvent(app, orgId, 'core.product.created', { entityId: tea.id })).status,
    ).toBe(204);
    await deliverEvent(app, orgId, 'core.product.created', { entityId: noCode.id });

    expect(erkhet.received.length).toBe(before + 1);
    expect(erkhet.received.at(-1)).toMatchObject({
      action: 'product-change',
      payload: {
        orderInfos: {
          action: 'create',
          oldCode: 'T1',
          object: {
            code: 'T1',
            name: 'Tea',
            measureUnit: 'pcs',
            unitPrice: 55,
            costAccount: '6101',
            saleAccount: '5101',
            defaultCategory: 'GOODS',
          },
        },
      },
    });

    const person = addCustomer(orgId, { firstName: 'Bold', lastName: 'Bat', code: 'C-1' });

    await deliverEvent(app, orgId, 'core.customer.created', { subjectId: person.id });
    editCustomer(orgId, person.id, { code: 'C-2' });
    await deliverEvent(app, orgId, 'core.customer.updated', { subjectId: person.id });

    expect(erkhet.received.at(-1)).toMatchObject({
      action: 'customer-change',
      payload: {
        orderInfos: {
          action: 'update',
          oldCode: 'C-1',
          object: { code: 'C-2', name: 'Bold Bat', defaultCategory: 'PEOPLE' },
        },
      },
    });

    const firm = addCompany(orgId, 'Acme LLC', 'F-1');

    await deliverEvent(app, orgId, 'core.company.created', { subjectId: firm.id });
    await deliverEvent(app, orgId, 'core.company.deleted', { subjectId: firm.id });

    expect(erkhet.received.at(-1)).toMatchObject({
      action: 'customer-change',
      payload: { orderInfos: { action: 'delete', oldCode: 'F-1', object: { code: 'F-1' } } },
    });
    await expect(client.erkhet.syncLogs({ contentType: 'company' })).resolves.toMatchObject({
      items: [{ status: 'success' }, { status: 'success' }],
    });
  });

  it('copies nothing while Erkhet is off', async () => {
    const orgId = 'org-ec2';
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: 'T1' });
    const before = erkhet.received.length;

    await deliverEvent(app, orgId, 'core.product.updated', { entityId: tea.id });

    expect(erkhet.received.length).toBe(before);
  });
});
