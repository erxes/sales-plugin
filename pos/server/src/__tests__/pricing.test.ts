import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { answer, startSalesApi } from './salesApi.ts';
import { COUPON, couponChecks, HAPPY_HOUR, pricing } from './salesApiOffers.ts';
import { till } from './till.ts';

const server = startSalesApi();

// Two lattes (850,000 each) and a tea (400,000).
const cart = {
  type: 'eat' as const,
  items: [
    { productId: 'p1', quantity: 2 },
    { productId: 'p2', quantity: 1 },
  ],
};

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  pricing.plans.clear();
  pricing.down = false;
  pricing.checks.length = 0;
  couponChecks.length = 0;
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

describe('pricing plans', () => {
  it('takes what a plan gives off each unit, and says which plan', async () => {
    pricing.plans.set('p1', { name: 'Happy hour', value: 85_000 });

    const order = await (await till()).orders.save(cart);

    expect(order.totalAmount).toBe(2_100_000 - 170_000);
    expect(order.items).toMatchObject([
      {
        productId: 'p1',
        discountPercent: 10,
        discount: 170_000,
        discounts: [{ kind: 'pricing', percent: 10, title: 'Happy hour' }],
      },
      { productId: 'p2', discount: 0, discounts: [] },
    ]);
    expect(pricing.checks[0]).toMatchObject({
      totalAmount: 2_100_000,
      items: [
        { itemId: '0', productId: 'p1', quantity: 2, price: 850_000 },
        { itemId: '1', productId: 'p2', quantity: 1, price: 400_000 },
      ],
    });
  });

  it('adds the units a plan gives free', async () => {
    pricing.plans.set('p1', { name: 'Tea with lattes', value: 0, bonusProductIds: ['p2'] });

    const order = await (
      await till()
    ).orders.save({ ...cart, items: [{ productId: 'p1', quantity: 2 }] });

    expect(order.totalAmount).toBe(1_700_000);
    expect(order.items).toMatchObject([
      { productId: 'p1', isPackage: false },
      { productId: 'p2', quantity: 1, unitPrice: 0, isPackage: true },
    ]);
  });

  it('checks the coupon on what the plans left, and keeps each part', async () => {
    pricing.plans.set('p1', { name: 'Happy hour', value: 85_000 });

    const order = await (
      await till({ acceptCoupons: true })
    ).orders.save({
      ...cart,
      couponCode: COUPON.code,
    });

    // Lattes: 10% by the plan, then the coupon's 10% of the 90% left.
    expect(order.items[0]).toMatchObject({
      discountPercent: 19,
      discount: 323_000,
      discounts: [
        { kind: 'pricing', percent: 10 },
        { kind: 'coupon', percent: 9 },
      ],
    });
    expect(couponChecks[0]?.lines[0]).toEqual({ productId: 'p1', quantity: 2, unitPrice: 765_000 });
  });

  it('sells at the config’s prices when the sales API can’t price, and the preview says why', async () => {
    pricing.down = true;

    const api = await till();

    expect((await api.orders.save(cart)).totalAmount).toBe(2_100_000);
    expect(await api.orders.preview(cart)).toMatchObject({
      total: 2_100_000,
      pricingError: 'Pricing is down',
    });
  });

  it('prices an order again from when it began', async () => {
    const api = await till();
    const order = await api.orders.save(cart);

    await api.orders.save({ ...cart, id: order.id });

    expect(pricing.checks.map((check) => check.orderCreatedAt ?? null)).toEqual([
      null,
      order.createdAt.toISOString(),
    ]);
  });

  it('tells the till where the scheduled plans for its products stand', async () => {
    const api = await till();

    expect(await api.pricing.schedule({ productIds: ['p1', 'p2'] })).toEqual([
      {
        ...HAPPY_HOUR,
        endsAt: new Date(HAPPY_HOUR.endsAt),
      },
    ]);
    expect(await api.pricing.schedule({ productIds: ['p2'] })).toEqual([]);
  });
});
