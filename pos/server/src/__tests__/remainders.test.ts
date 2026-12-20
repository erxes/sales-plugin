import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { answer, pushed, startSalesApi, stock } from './salesApi.ts';
import { coreStock } from './salesApiStock.ts';
import { till } from './till.ts';

const server = startSalesApi();

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  stock.clear();
  pushed.orders = [];
  Object.assign(coreStock, { available: new Map(), taken: [], cancelled: [], down: false });
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

const sell = (api: Awaited<ReturnType<typeof till>>, quantity: number) =>
  api.orders.save({ type: 'eat', items: [{ productId: 'p1', quantity }] });

describe('remainders', () => {
  it('keeps the menu’s stock from Erkhet', async () => {
    const api = await till();

    stock.set('p1', 5).set('p2', 0);

    expect(await api.remainders.refetch()).toMatchObject({ count: 2 });
    expect(await api.remainders.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId: 'p1', remainder: 5 }),
        expect.objectContaining({ productId: 'p2', remainder: 0 }),
      ]),
    );
  });

  it('takes a paid order off the kept stock', async () => {
    const api = await till();

    stock.set('p1', 5);
    await api.remainders.refetch();

    const order = await sell(api, 2);

    await api.orders.addPayment({ id: order.id, cashAmount: order.totalAmount });
    await api.orders.settle({ id: order.id });

    expect(await api.remainders.list()).toMatchObject([{ productId: 'p1', remainder: 3 }]);
  });

  it('keeps fractions exact: 0.3 kg less 0.1 and 0.2 sold is 0', async () => {
    const api = await till();

    stock.set('p1', 0.3);
    await api.remainders.refetch();

    for (const quantity of [0.1, 0.2]) {
      const order = await sell(api, quantity);

      await api.orders.addPayment({ id: order.id, cashAmount: order.totalAmount });
      await api.orders.settle({ id: order.id });
    }

    expect(await api.remainders.list()).toMatchObject([{ productId: 'p1', remainder: 0 }]);
  });

  it('sells no more than the stock when the POS checks it', async () => {
    const api = await till({ checkRemainder: true });

    stock.set('p1', 1);
    await api.remainders.refetch();

    await expect(sell(api, 2)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(sell(api, 1)).resolves.toMatchObject({ totalAmount: 850_000 });
  });

  it('doesn’t check a category the POS excludes, nor a POS that doesn’t check', async () => {
    stock.set('p1', 0);

    const excluded = await till({ checkRemainder: true, checkExcludeCategoryIds: ['cat-1'] });

    await excluded.remainders.refetch();
    await expect(sell(excluded, 1)).resolves.toBeTruthy();

    const unchecked = await till();

    await expect(sell(unchecked, 1)).resolves.toBeTruthy();
  });
});

/** A sale of `quantity` lattes, paid in cash, not yet closed. */
const pay = async (api: Awaited<ReturnType<typeof till>>, quantity: number) => {
  const order = await sell(api, quantity);

  await api.orders.addPayment({ id: order.id, cashAmount: order.totalAmount });

  return order;
};

/** Any time: the order closed. */
const closed: unknown = expect.any(Date);

describe('taking stock in erxes before an order closes', () => {
  it('refuses to close an order core is short of, and keeps what core said is left', async () => {
    const api = await till({ checkRemainder: true });

    coreStock.available.set('p1', 1);

    const order = await pay(api, 2);

    await expect(api.orders.settle({ id: order.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Үлдэгдэл хүрэхгүй байна (Latte: үлдэгдэл 1)',
    });
    await expect(api.orders.detail({ id: order.id })).resolves.toMatchObject({ paidAt: null });
    expect(await api.remainders.list()).toMatchObject([{ productId: 'p1', remainder: 1 }]);

    // The cashier cancels it: erxes had it, so it goes there too, with what core took.
    await api.orders.cancel({ id: order.id });
    expect(coreStock.cancelled).toEqual([order.id]);
  });

  it('closes an order once core took its goods, pushed before the take', async () => {
    const api = await till({ checkRemainder: true });

    coreStock.available.set('p1', 3);

    const order = await pay(api, 2);

    await expect(api.orders.settle({ id: order.id })).resolves.toMatchObject({
      paidAt: closed,
    });
    expect(coreStock.taken).toEqual([order.id]);
    expect(pushed.orders.find((one) => one.id === order.id)).toMatchObject({ paidAt: null });
  });

  it('closes an order as the kept stock allowed when erxes is out of reach', async () => {
    const api = await till({ checkRemainder: true });

    coreStock.down = true;

    const order = await pay(api, 2);

    await expect(api.orders.settle({ id: order.id })).resolves.toMatchObject({
      paidAt: closed,
    });
  });

  it('asks nothing of a POS that doesn’t check stock', async () => {
    const api = await till();

    coreStock.available.set('p1', 0);

    const order = await pay(api, 2);

    await expect(api.orders.settle({ id: order.id })).resolves.toBeTruthy();
    expect(coreStock.taken).toEqual([]);
  });
});
