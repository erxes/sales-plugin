import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { clientAs, eventsOf } from '#/test/client.ts';
import { startApp } from '#/test/app.ts';

const app = await startApp();

afterAll(app.close);

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

const line = { productId: 'p-tea', name: 'Tea', quantity: 2, unitPrice: 5_500 };

const paidOrder = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-14T02:00:00Z',
  paidAt: '2026-11-14T02:05:00Z',
  status: 'complete',
  cashAmount: 11_000,
  lines: [line],
  ...fields,
});

/** A paid order of `quantity` of a product at 10,000. */
const weighed = (quantity: number) =>
  paidOrder('a', {
    cashAmount: 3_000,
    lines: [{ productId: 'p-tea', name: 'Tea', quantity, unitPrice: 10_000 }],
  });

const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { id: posId, token } = await client.pos.create({ name: 'Till' });

  const push = async (...orders: ReturnType<typeof paidOrder>[]) =>
    Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

  return { client, posId, push };
};

describe('pos push', () => {
  it('keeps a paid order as it was paid, and lets it move along or be returned', async () => {
    const { client, push } = await setUp('org-p1');
    const [first] = await push(paidOrder('a', { buyerType: 'customer', buyerId: 'cust-1' }));
    const id = first?.id ?? '';

    await client.posOrders.changePayments({ id, cashAmount: 5_000, mobileAmount: 6_000 });

    const changed = await push(
      paidOrder('a', { lines: [{ ...line, quantity: 3 }], cashAmount: 16_500 }),
      paidOrder('a', { buyerType: 'customer', buyerId: 'cust-2' }),
      paidOrder('a', { paidAt: null, status: 'new', buyerType: 'customer', buyerId: 'cust-1' }),
    );

    expect(changed).toEqual([
      {
        clientId: 'a',
        error:
          "Order N-a is paid, so its lines, buyer can't change: return it and take a new order",
      },
      {
        clientId: 'a',
        error: "Order N-a is paid, so its buyer can't change: return it and take a new order",
      },
      {
        clientId: 'a',
        error:
          "Order N-a is paid, so its payment time can't change: return it and take a new order",
      },
    ]);

    // The till moves it along, with the payments it took: the office's correction stays.
    await expect(
      push(
        paidOrder('a', {
          buyerType: 'customer',
          buyerId: 'cust-1',
          status: 'done',
          description: 'Picked up',
        }),
      ),
    ).resolves.toEqual([{ clientId: 'a', id }]);

    await expect(client.posOrders.get({ id })).resolves.toMatchObject({
      status: 'done',
      description: 'Picked up',
      totalAmount: 11_000,
      cashAmount: 5_000,
      mobileAmount: 6_000,
      buyerId: 'cust-1',
      lines: [{ quantity: 2, amount: 11_000 }],
    });

    await expect(
      push(
        paidOrder('a', {
          buyerType: 'customer',
          buyerId: 'cust-1',
          status: 'return',
          returnInfo: { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' },
        }),
      ),
    ).resolves.toEqual([{ clientId: 'a', id }]);
    await expect(client.posOrders.get({ id })).resolves.toMatchObject({ status: 'return' });
  });

  it('keeps a returned order returned, with its return details', async () => {
    const { client, push } = await setUp('org-p5');
    const returnInfo = { cashAmount: 11_000, returnedAt: '2026-11-14T03:00:00Z' };
    const [first] = await push(paidOrder('a', { status: 'return', returnInfo }));
    const id = first?.id ?? '';

    // An older push arriving late, then the return pushed again without its details.
    await expect(push(paidOrder('a'))).resolves.toEqual([
      { clientId: 'a', error: 'Order N-a was returned, and stays returned' },
    ]);
    await expect(push(paidOrder('a', { status: 'return' }))).resolves.toEqual([
      { clientId: 'a', id },
    ]);
    await expect(client.posOrders.get({ id })).resolves.toMatchObject({
      status: 'return',
      returnInfo: { cashAmount: 11_000 },
    });
  });

  it('keeps quantities to four decimal places, so a paid order pushed again still matches', async () => {
    const { client, push } = await setUp('org-p4');

    const [first] = await push(weighed(0.1 + 0.2));

    await expect(push(weighed(0.3))).resolves.toEqual([{ clientId: 'a', id: first?.id }]);
    await expect(client.posOrders.get({ id: first?.id ?? '' })).resolves.toMatchObject({
      lines: [{ quantity: 0.3, amount: 3_000 }],
    });
  });

  it('saves an order once when the till pushes it several times at once', async () => {
    const { client, posId, push } = await setUp('org-p2');

    const pushes = await Promise.all([1, 2, 3, 4, 5].map(() => push(paidOrder('a'))));
    const ids = new Set(pushes.flat().map((saved) => saved.id));

    expect(ids.size).toBe(1);
    expect((await client.posOrders.list({ posId })).items).toHaveLength(1);
    expect((await eventsOf('org-p2')).map((event) => event.type)).toEqual([
      'sales.pos_order.created',
      'sales.pos_order.paid',
    ]);
  });

  it('answers for each order, and an order the database refuses holds back no other', async () => {
    const { client, posId, push } = await setUp('org-p3');
    const orders = Array.from({ length: 100 }, (_, index) => paidOrder(`o${index}`));

    // Postgres stores no NUL character: this one order fails as it is written.
    orders[40] = paidOrder('o40', { description: 'bad\u0000note' });

    const saved = await push(...orders);

    expect(saved.map((result) => result.clientId)).toEqual(orders.map((order) => order.id));
    expect(saved[40]).toEqual({ clientId: 'o40', error: 'The order was not saved: push it again' });
    expect(saved.filter((result) => result.id)).toHaveLength(99);
    expect((await client.posOrders.list({ posId, limit: 100 })).items).toHaveLength(99);
  });
});
