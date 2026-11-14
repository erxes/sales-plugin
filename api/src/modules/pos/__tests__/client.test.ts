import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { createApp } from '#/server.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

const Message = z.object({ message: z.string() });
const Saved = z.object({
  orders: z.array(z.object({ clientId: z.string(), id: z.string().optional() }).loose()),
});
const Config = z
  .object({
    productGroups: z.array(z.object({ products: z.array(z.object({ name: z.string() })) })),
  })
  .loose();
const Cover = z.object({ id: z.string() });

const call = async (token: string, path: string, body?: unknown) => {
  const response = await fetch(`${base}/pos-client${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const json: unknown = await response.json();

  return { status: response.status, json };
};

const order = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-10T02:15:00Z',
  type: 'eat',
  lines: [
    { productId: 'p-tea', name: 'Tea', quantity: 2, unitPrice: 300_000 },
    { productId: 'p-cake', name: 'Cake', quantity: 1, unitPrice: 500_000, discount: 100_000 },
  ],
  ...fields,
});

describe('pos client', () => {
  it('pulls its settings, menu with core products, and tables', async () => {
    const drinks = await addCategory('org-c1', 'Drinks');
    const hot = await addCategory('org-c1', 'Hot', drinks.id);
    const cold = await addCategory('org-c1', 'Cold', drinks.id);
    const tea = await addProduct('org-c1', { name: 'Tea', categoryId: hot.id, price: 300_000 });

    await addProduct('org-c1', { name: 'Cola', categoryId: cold.id });
    await addProduct('org-c1', { name: 'Old tea', categoryId: hot.id, status: 'archived' });

    const extra = await addProduct('org-c1', { name: 'Gift wrap' });
    const service = await addProduct('org-c1', { name: 'Service' });
    const client = clientAs('org-c1');
    const created = await client.pos.create({ name: 'Bar', serviceChargeProductId: service.id });

    await client.pos.setProductGroups({
      posId: created.id,
      groups: [
        {
          name: 'Drinks',
          categoryIds: [drinks.id],
          excludedCategoryIds: [cold.id],
          productIds: [extra.id],
        },
      ],
    });
    await client.pos.setSlots({ posId: created.id, slots: [{ code: 'T1' }] });

    const { status, json } = await call(created.token, '/config');
    const body = Config.parse(json);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      pos: { id: created.id, name: 'Bar' },
      currency: 'MNT',
      slots: [{ code: 'T1' }],
      extraProducts: [{ id: service.id }],
    });
    expect(body.productGroups[0]?.products.map((p) => p.name).toSorted()).toEqual([
      'Gift wrap',
      tea.name,
    ]);
    expect((await client.pos.get({ id: created.id })).lastSyncedAt).toBeInstanceOf(Date);
  });

  it('refuses unknown tokens and bad bodies', async () => {
    expect((await call('pos_forged', '/config')).status).toBe(401);
    expect((await fetch(`${base}/pos-client/config`)).status).toBe(401);

    const { token } = await clientAs('org-c2').pos.create({ name: 'Till' });
    const bad = await call(token, '/orders', { orders: [{ id: 'o1' }] });

    expect(bad.status).toBe(400);
    expect(Message.parse(bad.json).message).toContain('number');
  });

  it('saves pushed orders once, totals their lines and publishes created and paid', async () => {
    const client = clientAs('org-c3');
    const { id: posId, token } = await client.pos.create({
      name: 'Cafe',
      paymentTypes: [{ type: 'voucher', title: 'Gift voucher' }],
    });
    const buyer = { buyerType: 'customer', buyerId: 'cust-1' };

    const first = await call(token, '/orders', { orders: [order('a', buyer)] });

    expect(first.status).toBe(200);

    const firstId = Saved.parse(first.json).orders[0]?.id;

    expect(firstId).toBeTypeOf('string');

    expect(Saved.parse(first.json).orders.map((saved) => saved.clientId)).toEqual(['a']);

    const paid = {
      ...buyer,
      status: 'complete',
      paidAt: '2026-11-10T02:30:00Z',
      cashAmount: 700_000,
      paidAmounts: [{ type: 'voucher', amount: 300_000 }],
    };
    const again = await call(token, '/orders', {
      orders: [order('a', paid), order('a', paid), order('b', { paidAt: paid.paidAt })],
    });

    expect(Saved.parse(again.json).orders).toEqual([
      { clientId: 'a', id: firstId ?? '' },
      { clientId: 'a', id: firstId ?? '' },
      { clientId: 'b', error: 'The payments add up to 0, not the total 1000000' },
    ]);

    const { items } = await client.posOrders.list({ posId });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ totalAmount: 1_000_000, status: 'complete', posName: 'Cafe' });

    const detail = await client.posOrders.get({ id: firstId ?? '' });

    expect(detail.lines.map((line) => [line.name, line.amount])).toEqual([
      ['Tea', 600_000],
      ['Cake', 400_000],
    ]);

    const events = (await eventsOf('org-c3')).map((event) => event.type);

    expect(events).toEqual(['sales.pos_order.created', 'sales.pos_order.paid']);
  });

  it('upserts covers and keeps the office note', async () => {
    const client = clientAs('org-c4');
    const { id: posId, token } = await client.pos.create({ name: 'Till' });
    const cover = {
      id: 'cover-1',
      endAt: '2026-11-10T12:00:00Z',
      details: [
        {
          paidType: 'cash',
          paidSummary: [{ kind: 'note', kindOfVal: 1000, value: 3, amount: 3000 }],
        },
      ],
    };

    const saved = await call(token, '/covers', cover);

    expect(saved.status).toBe(200);

    const coverId = Cover.parse(saved.json).id;

    await client.posCovers.update({ id: coverId, note: 'Counted twice' });
    await call(token, '/covers', { ...cover, status: 'confirm' });

    await expect(client.posCovers.get({ id: coverId })).resolves.toMatchObject({
      status: 'confirm',
      note: 'Counted twice',
      posName: 'Till',
    });
    await expect(client.posCovers.list({ posId })).resolves.toMatchObject({
      items: [{ id: coverId }],
    });
    await expect(client.posCovers.remove({ id: coverId })).resolves.toEqual({
      id: coverId,
    });
    await expect(client.posCovers.list({})).resolves.toMatchObject({ items: [] });
  });
});
