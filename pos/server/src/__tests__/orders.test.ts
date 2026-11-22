import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { pushOutbox } from '#/sync/push.ts';
import { ACME, answer, config, PASSWORD, pushed, startSalesApi, TOKEN } from './salesApi.ts';
import { hub, till } from './till.ts';

const server = startSalesApi();

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  pushed.orders = [];
  pushed.covers = [];
  pushed.refuse.clear();
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

describe('orders', () => {
  it('numbers the day’s orders and prices them at the POS’s prices', async () => {
    const api = await till();
    const first = await api.orders.save({ type: 'eat', items: [{ productId: 'p1', quantity: 2 }] });

    const second = await api.orders.save({
      type: 'take',
      items: [{ productId: 'p2', quantity: 1 }],
    });

    expect(first.number).toMatch(/^\d{8}_0001$/);
    expect(second.number).toMatch(/^\d{8}_0002$/);
    expect(first.totalAmount).toBe(1_700_000);
    expect(first.items).toMatchObject([
      { name: 'Latte', quantity: 2, unitPrice: 850_000, status: 'new' },
    ]);
    // Without a kitchen screen an order is complete at once.
    expect(first.status).toBe('complete');
  });

  it('lists orders sorted as asked, by due date, and without pre-orders', async () => {
    const api = await till();
    const tomorrow = new Date(Date.now() + 86_400_000);
    const now = await api.orders.save({ items: [{ productId: 'p1', quantity: 1 }] });

    const pre = await api.orders.save({
      items: [{ productId: 'p2', quantity: 1 }],
      isPre: true,
      dueAt: tomorrow,
    });

    const ids = async (filter: Parameters<typeof api.orders.list>[0]) =>
      (await api.orders.list(filter)).orders.map((order) => order.id);

    expect(await ids({ sortField: 'createdAt', sortDirection: 'asc' })).toEqual([now.id, pre.id]);
    expect(await ids({ sortField: 'createdAt', sortDirection: 'desc' })).toEqual([pre.id, now.id]);
    expect(await ids({ excludePre: true })).toEqual([now.id]);
    expect(await ids({ dueFrom: new Date(), dueTo: new Date(tomorrow.getTime() + 1) })).toEqual([
      pre.id,
    ]);
  });

  it('refuses a product the POS doesn’t sell, and fractions it bans', async () => {
    const api = await till({ banFractions: true });

    await expect(
      api.orders.save({ items: [{ productId: 'nope', quantity: 1 }] }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      api.orders.save({ items: [{ productId: 'p1', quantity: 1.5 }] }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('adds the service charge line', async () => {
    const base = config();

    answer.body = {
      ...base,
      pos: { ...base.pos, serviceChargePercent: 10, serviceChargeProductId: 'svc' },
      extraProducts: [
        { ...base.productGroups[0]?.products[1], id: 'svc', name: 'Service', price: 0 },
      ],
    };
    await hub().configs.fetch({ token: TOKEN });

    const { token } = await hub().auth.login({
      posId: 'pos-1',
      email: 'cashier@shop.test',
      password: PASSWORD,
    });

    const order = await hub(token).orders.save({ items: [{ productId: 'p1', quantity: 1 }] });

    expect(order.totalAmount).toBe(935_000);
    expect(order.items.at(-1)).toMatchObject({
      name: 'Service',
      unitPrice: 85_000,
      isPackage: true,
    });
  });

  it('sends an order to the kitchen and splits more of a started line into a new one', async () => {
    const api = await till({ kitchenScreen: { isActive: true } });
    const order = await api.orders.save({ items: [{ productId: 'p1', quantity: 1 }] });

    expect(order.status).toBe('new');

    await api.orders.changeStatus({ id: order.id, status: 'done' });

    const more = await api.orders.save({
      id: order.id,
      items: [{ id: order.items[0]?.id, productId: 'p1', quantity: 3 }],
    });

    expect(more.status).toBe('reDoing');
    expect(more.items.map(({ quantity, status }) => ({ quantity, status }))).toEqual([
      { quantity: 1, status: 'done' },
      { quantity: 2, status: 'new' },
    ]);
  });
});

describe('kitchen', () => {
  it('starts an order when a line is done, and readies it when every line is', async () => {
    const api = await till({ kitchenScreen: { isActive: true } });

    const order = await api.orders.save({
      items: [
        { productId: 'p1', quantity: 1 },
        { productId: 'p2', quantity: 1 },
      ],
    });

    const [latte, tea] = order.items;

    const started = await api.orders.changeItemStatus({ id: latte?.id ?? '', status: 'done' });

    expect(started.status).toBe('doing');

    const ready = await api.orders.changeItemStatus({ id: tea?.id ?? '', status: 'done' });

    expect(ready.status).toBe('done');
  });

  it('leaves an order out of the kitchen as it is when its printed lines are marked', async () => {
    const api = await till();
    const order = await api.orders.save({ items: [{ productId: 'p1', quantity: 1 }] });

    const printed = await api.orders.changeItemStatus({
      id: order.items[0]?.id ?? '',
      status: 'done',
    });

    expect(printed).toMatchObject({ status: 'complete', items: [{ status: 'done' }] });
  });
});

describe('payments', () => {
  it('takes payments up to the total, settles, and pushes the paid order once online', async () => {
    const api = await till();
    const order = await api.orders.save({ items: [{ productId: 'p1', quantity: 1 }] });

    await api.orders.addPayment({ id: order.id, cashAmount: 500_000 });
    await expect(
      api.orders.addPayment({ id: order.id, cashAmount: 500_000 }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(api.orders.settle({ id: order.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    await api.orders.addPayment({ id: order.id, paidAmounts: [{ type: 'card', amount: 350_000 }] });

    const paid = await api.orders.settle({
      id: order.id,
      billType: 'company',
      registerNumber: '1234567',
    });

    expect(paid.paidAt).toBeInstanceOf(Date);
    expect(paid.syncState).toBe('pending');

    await pushOutbox();

    expect(pushed.orders).toMatchObject([
      { id: order.id, cashAmount: 500_000, billTo: { type: 'company', regNo: '1234567' } },
    ]);
    expect((await api.orders.detail({ id: order.id })).syncState).toBe('synced');
    expect(await api.sync.status()).toMatchObject({ pending: 0, synced: 1, refused: [] });
  });

  it('keeps an order sales refused, with why, and sends it again on demand', async () => {
    const api = await till();
    const order = await api.orders.save({ items: [{ productId: 'p2', quantity: 1 }] });

    await api.orders.addPayment({ id: order.id, cashAmount: 400_000 });
    await api.orders.settle({ id: order.id });
    pushed.refuse.add(order.id);
    await pushOutbox();

    expect((await api.sync.status()).refused).toEqual([
      { id: order.id, number: order.number, error: 'Refused by the fake' },
    ]);

    pushed.refuse.clear();
    await api.sync.now();

    expect((await api.orders.detail({ id: order.id })).syncState).toBe('synced');
  });

  it('returns a paid order only for what was paid', async () => {
    const api = await till();
    const order = await api.orders.save({ items: [{ productId: 'p2', quantity: 1 }] });

    await api.orders.addPayment({ id: order.id, cashAmount: 400_000 });
    await api.orders.settle({ id: order.id });

    await expect(api.orders.return({ id: order.id, cashAmount: 100 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    const returned = await api.orders.return({ id: order.id, cashAmount: 400_000 });

    expect(returned).toMatchObject({ status: 'return', syncState: 'pending' });
  });

  it('cancels only an unpaid order', async () => {
    const api = await till();
    const order = await api.orders.save({ items: [{ productId: 'p2', quantity: 1 }] });

    await api.orders.cancel({ id: order.id });

    await expect(api.orders.detail({ id: order.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('asks for the POS’s order password before deleting an order', async () => {
    const api = await till({ orderPassword: '1234' });
    const order = await api.orders.save({ items: [{ productId: 'p2', quantity: 1 }] });

    await expect(api.orders.cancel({ id: order.id, password: '0000' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(api.orders.cancel({ id: order.id, password: '1234' })).resolves.toEqual({
      id: order.id,
    });
  });
});

describe('buyers', () => {
  it('finds a buyer through the sales API and keeps it on the order and its push', async () => {
    const api = await till();
    const [bold] = await api.buyers.search({ kind: 'customer', search: 'Bold' });

    expect(bold).toMatchObject({ id: 'cust-1', name: 'Bold' });

    const order = await api.orders.save({
      items: [{ productId: 'p2', quantity: 1 }],
      buyerType: 'customer',
      buyerId: bold?.id,
      buyerName: bold?.name,
    });

    expect(order).toMatchObject({ buyerType: 'customer', buyerId: 'cust-1', buyerName: 'Bold' });

    await api.orders.addPayment({ id: order.id, cashAmount: 400_000 });
    await api.orders.settle({ id: order.id });
    await pushOutbox();

    expect(pushed.orders).toMatchObject([{ buyerType: 'customer', buyerId: 'cust-1' }]);
  });

  it('finds the company a receipt is made out to, or says the number is unknown', async () => {
    const api = await till();

    await expect(api.buyers.findCompany({ no: ACME.regNo })).resolves.toEqual({
      tin: ACME.tin,
      name: ACME.name,
    });
    await expect(api.buyers.findCompany({ no: '7654321' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'No company with registration number 7654321',
    });
  });

  it('asks for a phone or an email before adding a customer', async () => {
    const api = await till();

    await expect(api.buyers.create({ firstName: 'Tuya' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});

describe('covers', () => {
  it('counts the cashier’s takings since the last cash-up, and pushes a confirmed one', async () => {
    const api = await till();
    const order = await api.orders.save({ items: [{ productId: 'p2', quantity: 1 }] });

    await api.orders.addPayment({ id: order.id, cashAmount: 400_000 });
    await api.orders.settle({ id: order.id });

    const { amounts, beginAt } = await api.covers.amounts({ endAt: new Date() });
    const { paidAt } = await api.orders.detail({ id: order.id });

    expect(amounts).toEqual([{ paidType: 'cash', amount: 400_000 }]);
    // The first cash-up begins at the first sale it counts.
    expect(beginAt).toEqual(paidAt);

    const cover = await api.covers.save({
      beginAt: new Date(Date.now() - 3_600_000),
      endAt: new Date(),
      details: [{ paidType: 'cash', expected: 400_000, counted: 400_000 }],
    });

    await api.covers.confirm({ id: cover.id });
    await pushOutbox();

    expect(pushed.covers).toMatchObject([{ id: cover.id, status: 'confirm' }]);
    await expect(api.covers.remove({ id: cover.id })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('lists the cash-ups that ended in the range, with who changed each last', async () => {
    const api = await till();
    const hour = 3_600_000;
    const now = Date.now();

    const saveEnding = (agoHours: number) =>
      api.covers.save({
        beginAt: new Date(now - (agoHours + 1) * hour),
        endAt: new Date(now - agoHours * hour),
      });

    const recent = await saveEnding(1);

    await saveEnding(48);

    expect(
      await api.covers.list({ from: new Date(now - 24 * hour), to: new Date(now) }),
    ).toMatchObject([{ id: recent.id, userId: 'cashier-1', updatedBy: 'cashier-1' }]);
  });
});
