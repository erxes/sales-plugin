import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { answer, pushed, startSalesApi } from './salesApi.ts';
import { POINTS, spending } from './salesApiPoints.ts';
import { till } from './till.ts';

const server = startSalesApi();

/** A POS whose customers may pay with their points. */
const POS = { paymentTypes: [{ type: POINTS.type, title: 'Points', walletId: POINTS.walletId }] };

// Bold buys two lattes and a tea (2,100,000); their 120 points pay up to 1,200,000 of it.
const sale = {
  buyerType: 'customer' as const,
  buyerId: 'cust-1',
  items: [
    { productId: 'p1', quantity: 2 },
    { productId: 'p2', quantity: 1 },
  ],
};

const points = (amount: number) => [{ type: POINTS.type, amount }];

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  pushed.orders = [];
  spending.takes.length = 0;
  spending.down = false;
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

describe('paying with points', () => {
  it('offers what the buyer’s points may still pay, and takes what the sales API allows', async () => {
    const api = await till(POS);
    const order = await api.orders.save(sale);
    const limit = () => api.loyalty.spendLimit({ id: order.id, type: POINTS.type });

    expect(await limit()).toMatchObject({ balance: 120, maxAmount: 1_200_000, blocked: null });

    await api.orders.addPayment({ id: order.id, paidAmounts: points(500_000) });

    expect(await limit()).toMatchObject({ maxAmount: 700_000 });

    await expect(
      api.orders.addPayment({ id: order.id, paidAmounts: points(800_000) }),
    ).rejects.toThrow('Not enough points');

    // Each take is of all the order would pay with the wallet; the refused one took nothing.
    expect(spending.takes.map((take) => take.amount)).toEqual([500_000]);
    expect(spending.takes.map((take) => take.orderClientId)).toEqual([order.id]);
    expect((await api.orders.detail({ id: order.id })).paidAmounts).toEqual(points(500_000));
  });

  it('needs a buyer and the internet', async () => {
    const api = await till(POS);
    const nobody = await api.orders.save({ ...sale, buyerId: null });

    await expect(
      api.orders.addPayment({ id: nobody.id, paidAmounts: points(100_000) }),
    ).rejects.toThrow('харилцагч сонгоно уу');

    const order = await api.orders.save(sale);

    spending.down = true;

    await expect(
      api.orders.addPayment({ id: order.id, paidAmounts: points(100_000) }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect((await api.orders.detail({ id: order.id })).paidAmounts).toEqual([]);
  });

  it('gives the points back when the cashier clears the payments', async () => {
    const api = await till(POS);
    const order = await api.orders.save(sale);

    await api.orders.addPayment({ id: order.id, paidAmounts: points(500_000) });
    await api.orders.clearPayments({ id: order.id });

    expect(spending.takes.map((take) => take.amount)).toEqual([500_000, 0]);
    expect((await api.orders.detail({ id: order.id })).paidAmounts).toEqual([]);
  });

  it('sends a sale paid with points to erxes as soon as it is paid', async () => {
    const api = await till(POS);
    const order = await api.orders.save(sale);

    await api.orders.addPayment({
      id: order.id,
      cashAmount: 1_600_000,
      paidAmounts: points(500_000),
    });
    await api.orders.settle({ id: order.id });

    expect(pushed.orders).toMatchObject([{ id: order.id, paidAmounts: points(500_000) }]);
  });

  it('keeps the points part for the same buyer, and gives it back for another', async () => {
    const api = await till(POS);
    const order = await api.orders.save(sale);

    await api.orders.addPayment({
      id: order.id,
      cashAmount: 1_000_000,
      paidAmounts: points(500_000),
    });

    const noted = await api.orders.save({ ...sale, id: order.id, description: 'No sugar' });

    expect(noted).toMatchObject({ cashAmount: 1_000_000, paidAmounts: points(500_000) });

    const other = await api.orders.save({ ...sale, id: order.id, buyerId: 'cust-2' });

    expect(other).toMatchObject({ cashAmount: 1_000_000, paidAmounts: [] });

    // The first buyer's points go back to them.
    expect(spending.takes.map(({ ownerId, amount }) => [ownerId, amount])).toEqual([
      ['cust-1', 500_000],
      ['cust-1', 0],
    ]);
  });

  it('gives the points back when the cashier cancels the order', async () => {
    const api = await till(POS);
    const order = await api.orders.save(sale);

    await api.orders.addPayment({ id: order.id, paidAmounts: points(500_000) });
    await api.orders.cancel({ id: order.id });

    expect(spending.takes.map((take) => take.amount)).toEqual([500_000, 0]);
  });

  it('gives what points paid back as points', async () => {
    const api = await till({ ...POS, adminIds: ['cashier-1'] });
    const order = await api.orders.save(sale);

    await api.orders.addPayment({
      id: order.id,
      cashAmount: 1_600_000,
      paidAmounts: points(500_000),
    });
    await api.orders.settle({ id: order.id });

    await expect(api.orders.return({ id: order.id, cashAmount: 2_100_000 })).rejects.toThrow(
      'оноогоор нь буцаана',
    );

    const returned = await api.orders.return({
      id: order.id,
      cashAmount: 1_600_000,
      paidAmounts: points(500_000),
    });

    expect(returned).toMatchObject({ status: 'return' });
  });
});
