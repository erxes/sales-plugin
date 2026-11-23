import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { pushOutbox } from '#/sync/push.ts';
import { answer, pushed, startSalesApi } from './salesApi.ts';
import { COUPON, couponChecks, HAPPY_HOUR, pricing } from './salesApiOffers.ts';
import { till } from './till.ts';

const server = startSalesApi();

// Two lattes: 1,700,000 at the POS's prices. A tea is 400,000.
const lattes = { type: 'eat' as const, items: [{ productId: 'p1', quantity: 2 }] };

// 10% off a latte.
const happyHour = { name: 'Happy hour', value: 85_000 };

/** The order saved again from the till's cart, which holds the cashier's lines only. */
const again = (order: { id: string; items: { id: string; isBonus: boolean }[] }, quantity = 2) => ({
  ...lattes,
  id: order.id,
  items: [{ id: order.items.find((item) => !item.isBonus)?.id, productId: 'p1', quantity }],
});

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  pushed.orders = [];
  pricing.plans.clear();
  pricing.asked = [];
  pricing.failure = null;
  couponChecks.length = 0;
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

describe('pricing plans', () => {
  it('take their discount off each unit, name the plan, and go out with the order', async () => {
    pricing.plans.set('p1', happyHour);

    const api = await till();

    const order = await api.orders.save({
      ...lattes,
      buyerType: 'customer',
      buyerId: 'cust-1',
      buyerName: 'Bold',
    });

    expect(order).toMatchObject({ totalAmount: 1_530_000, pricingSkipped: false });
    expect(order.items).toMatchObject([
      {
        unitPrice: 850_000,
        discount: 170_000,
        discountPercent: 10,
        discounts: [{ kind: 'pricing', percent: 10, title: 'Happy hour' }],
      },
    ]);
    expect(pricing.asked).toMatchObject([
      {
        totalAmount: 1_700_000,
        customer: { type: 'customer', id: 'cust-1' },
        items: [{ productId: 'p1', quantity: 2, price: 850_000 }],
      },
    ]);

    await api.orders.addPayment({ id: order.id, cashAmount: 1_530_000 });
    await api.orders.settle({ id: order.id });
    await pushOutbox();

    expect(pushed.orders).toMatchObject([
      {
        id: order.id,
        cashAmount: 1_530_000,
        lines: [{ productId: 'p1', unitPrice: 850_000, discount: 170_000, discountPercent: 10 }],
      },
    ]);
  });

  it('price an order again when it changes, telling the API when it began', async () => {
    const api = await till();
    const order = await api.orders.save(lattes);

    pricing.plans.set('p1', happyHour);

    const more = await api.orders.save(again(order, 3));

    expect(more.totalAmount).toBe(2_295_000);
    expect(pricing.asked.map((asked) => asked['orderCreatedAt'] ?? null)).toEqual([
      null,
      order.createdAt.toISOString(),
    ]);
    expect(pricing.asked.at(-1)).toMatchObject({ totalAmount: 2_550_000 });
  });

  it('give free units as their own line, which a save of the cart doesn’t double', async () => {
    pricing.plans.set('p1', { name: 'Tea on us', bonusProductIds: ['p2'] });

    const api = await till();
    const order = await api.orders.save(lattes);

    expect(order.totalAmount).toBe(1_700_000);
    expect(order.items).toMatchObject([
      { productId: 'p1', quantity: 2, discount: 0, isBonus: false, discounts: [] },
      {
        productId: 'p2',
        name: 'Tea',
        quantity: 1,
        unitPrice: 400_000,
        discount: 400_000,
        isBonus: true,
        discounts: [{ kind: 'pricing', percent: 100, title: 'Tea on us' }],
      },
    ]);

    const saved = await api.orders.save(again(order));

    expect(saved.items.filter((item) => item.isBonus)).toMatchObject([
      { id: order.items[1]?.id, quantity: 1 },
    ]);
  });

  it('keep the kitchen’s progress on free units, and send it only the new ones', async () => {
    pricing.plans.set('p1', { name: 'Tea on us', bonusProductIds: ['p2'] });

    const api = await till({ kitchenScreen: { isActive: true } });
    const order = await api.orders.save(lattes);

    await api.orders.changeStatus({ id: order.id, status: 'done' });

    expect((await api.orders.save(again(order))).status).toBe('done');

    pricing.plans.set('p1', { name: 'Tea on us', bonusProductIds: ['p2', 'p2'] });

    const more = await api.orders.save(again(order));

    expect(more.status).toBe('reDoing');
    expect(more.items.filter((item) => item.isBonus)).toMatchObject([
      { quantity: 1, status: 'done' },
      { quantity: 1, status: 'new' },
    ]);
  });

  it('come before a coupon, which is checked on what they left', async () => {
    pricing.plans.set('p1', happyHour);

    const api = await till({ acceptCoupons: true });
    const order = await api.orders.save({ ...lattes, couponCode: COUPON.code });

    // 10% by the plan, then the coupon's 10% of the 90% left.
    expect(order.items).toMatchObject([
      {
        discountPercent: 19,
        discount: 323_000,
        discounts: [
          { kind: 'pricing', percent: 10, title: 'Happy hour' },
          { kind: 'coupon', percent: 9, title: COUPON.title },
        ],
      },
    ]);
    expect(couponChecks[0]?.lines).toEqual([{ productId: 'p1', quantity: 2, unitPrice: 765_000 }]);
  });

  it('come before the cashier’s direct discount, which is checked on what they left', async () => {
    pricing.plans.set('p1', happyHour);

    const api = await till({
      permissionConfig: { cashiers: { directDiscount: true, directDiscountLimit: 10 } },
    });

    const order = await api.orders.save({ ...lattes, directDiscount: 10 });

    // The plan leaves 1,530,000 of 1,700,000, and 10% of that is 153,000.
    expect(order.totalAmount).toBe(1_377_000);
    expect(order.items).toMatchObject([
      {
        discount: 323_000,
        discountPercent: 19,
        discounts: [
          { kind: 'pricing', percent: 10 },
          { kind: 'direct', percent: 9 },
        ],
      },
    ]);

    // 160,000 is within 10% of 1,700,000 but not of 1,530,000.
    await expect(
      api.orders.save({ ...lattes, directDiscount: 160_000, directIsAmount: true }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('are skipped when the sales API is out of reach or failing, and the order says so', async () => {
    pricing.plans.set('p1', happyHour);
    pricing.failure = 'down';

    const api = await till();
    const order = await api.orders.save(lattes);

    expect(order).toMatchObject({ totalAmount: 1_700_000, pricingSkipped: true });
    expect(order.items).toMatchObject([{ discount: 0, discounts: [] }]);
    expect(await api.orders.preview(lattes)).toMatchObject({
      total: 1_700_000,
      pricingSkipped: true,
    });

    pricing.failure = 'error';

    expect(await api.orders.save(lattes)).toMatchObject({
      totalAmount: 1_700_000,
      pricingSkipped: true,
    });

    pricing.failure = null;

    expect(await api.orders.save(again(order))).toMatchObject({
      totalAmount: 1_530_000,
      pricingSkipped: false,
    });
  });

  it('don’t price an order that takes stock out', async () => {
    pricing.plans.set('p1', happyHour);

    const api = await till();
    const order = await api.orders.save({ ...lattes, type: 'spend' });

    expect(order).toMatchObject({ totalAmount: 1_700_000, pricingSkipped: false });
    expect(pricing.asked).toEqual([]);
  });

  it('tell the till where the scheduled plans for its products stand', async () => {
    const api = await till();

    expect(await api.pricing.schedule({ productIds: ['p1', 'p2'] })).toEqual([
      { ...HAPPY_HOUR, endsAt: new Date(HAPPY_HOUR.endsAt) },
    ]);
    expect(await api.pricing.schedule({ productIds: ['p2'] })).toEqual([]);
  });
});
