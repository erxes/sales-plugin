import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { answer, startSalesApi } from './salesApi.ts';
import { COUPON, couponChecks } from './salesApiOffers.ts';
import { till } from './till.ts';

const server = startSalesApi();

// Two lattes (1,700,000), which the coupon covers, and a tea (400,000), which it doesn't.
const cart = {
  type: 'eat' as const,
  items: [
    { productId: 'p1', quantity: 2 },
    { productId: 'p2', quantity: 1 },
  ],
};

const coupon = { kind: 'coupon', percent: COUPON.percent, title: COUPON.title };

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  couponChecks.length = 0;
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

describe('coupons', () => {
  it('takes its percent off the products it covers and keeps the code', async () => {
    const api = await till({ acceptCoupons: true });
    const order = await api.orders.save({ ...cart, couponCode: COUPON.code });

    expect(order.totalAmount).toBe(1_930_000);
    expect(order.couponCode).toBe(COUPON.code);
    expect(order.items).toMatchObject([
      { productId: 'p1', discountPercent: 10, discount: 170_000, discounts: [coupon] },
      { productId: 'p2', discountPercent: 0, discount: 0, discounts: [] },
    ]);
    expect(couponChecks[0]?.lines).toEqual([
      { productId: 'p1', quantity: 2, unitPrice: 850_000 },
      { productId: 'p2', quantity: 1, unitPrice: 400_000 },
    ]);
  });

  it('comes before the cashier’s direct discount, which takes its percent of what is left', async () => {
    const api = await till({
      acceptCoupons: true,
      permissionConfig: { cashiers: { directDiscount: true, directDiscountLimit: 20 } },
    });

    const order = await api.orders.save({ ...cart, couponCode: COUPON.code, directDiscount: 5 });

    // Lattes: the coupon's 170,000, then 5% of the 1,530,000 left; tea: 5% of 400,000.
    expect(order.totalAmount).toBe(1_833_500);
    expect(order.items).toMatchObject([
      {
        discountPercent: 14.5,
        discount: 246_500,
        discounts: [coupon, { kind: 'direct', percent: 4.5, title: null }],
      },
      { discountPercent: 5, discount: 20_000, discounts: [{ kind: 'direct', percent: 5 }] },
    ]);
  });

  it('refuses to save a code the sales API refuses', async () => {
    const api = await till({ acceptCoupons: true });

    await expect(api.orders.save({ ...cart, couponCode: 'NOPE' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'No coupon NOPE',
    });
    expect((await api.orders.list({})).orders).toEqual([]);
  });

  it('asks again for the order it saved, so the coupon it holds passes', async () => {
    const api = await till({ acceptCoupons: true });
    const order = await api.orders.save({ ...cart, couponCode: COUPON.code });

    await api.orders.save({ ...cart, id: order.id, couponCode: COUPON.code });

    expect(couponChecks.map((check) => check.orderId ?? null)).toEqual([null, order.id]);
  });
});

describe('preview', () => {
  it('prices the cart as saving it would, and saves nothing', async () => {
    const api = await till({ acceptCoupons: true });
    const preview = await api.orders.preview({ ...cart, couponCode: COUPON.code });

    expect(preview).toMatchObject({
      total: 1_930_000,
      coupon: { code: COUPON.code, title: COUPON.title },
      couponError: null,
    });
    expect(preview.lines).toMatchObject([{ discount: 170_000 }, { discount: 0 }]);
    expect((await api.orders.list({})).orders).toEqual([]);
  });

  it('leaves a refused code out and says why', async () => {
    const api = await till({ acceptCoupons: true });
    const preview = await api.orders.preview({ ...cart, couponCode: 'NOPE' });

    expect(preview).toMatchObject({
      total: 2_100_000,
      coupon: null,
      couponError: 'No coupon NOPE',
    });
  });
});
