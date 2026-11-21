import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { couponOf, staticCoupon } from './helpers.ts';

const app = await startApp();

afterAll(app.close);

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

const setUp = async (orgId: string, acceptCoupons = true) => {
  const client = clientAs(orgId);
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const { id: posId, token } = await client.pos.create({ name: 'Till', acceptCoupons });

  return { client, posId, token, tea };
};

const order = (id: string, productId: string, fields: Record<string, unknown> = {}) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-14T02:00:00Z',
  paidAt: '2026-11-14T02:05:00Z',
  status: 'complete',
  cashAmount: 9_000,
  buyerType: 'customer',
  buyerId: 'cust-1',
  couponCode: 'TILL',
  lines: [{ productId, name: 'Tea', quantity: 2, unitPrice: 5_000, discount: 1_000 }],
  ...fields,
});

describe('coupons at the POS', () => {
  it('checks a code for the till and redeems it once when the order is paid', async () => {
    const { client, token, tea } = await setUp('org-cpos1');
    await staticCoupon(client, 'TILL', { usageLimit: 2 });

    const checked = await app.callPos(token, '/coupons/check', {
      code: 'TILL',
      buyerType: 'customer',
      buyerId: 'cust-1',
      lines: [{ productId: tea.id, quantity: 2, unitPrice: 5_000 }],
    });

    expect(checked).toEqual({
      status: 200,
      json: {
        code: 'TILL',
        title: 'Spring',
        kind: 'percent',
        value: 10,
        discounts: [{ productId: tea.id, discountPercent: 10 }],
      },
    });

    const push = async (...orders: unknown[]) =>
      Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

    const [saved] = await push(order('a', tea.id));

    expect(saved?.error).toBeUndefined();
    await push(order('a', tea.id, { status: 'done' }));
    expect(await couponOf(client, 'TILL')).toMatchObject({ usageCount: 1, status: 'in_use' });

    // The order's own redemption passes the check again; nobody else's limit is touched.
    const again = await app.callPos(token, '/coupons/check', {
      code: 'TILL',
      orderId: 'a',
      lines: [{ productId: tea.id, quantity: 2, unitPrice: 5_000 }],
    });

    expect(again.status).toBe(200);

    await push(order('b', tea.id, { buyerId: 'cust-2' }));
    const [refused] = await push(order('c', tea.id, { buyerId: 'cust-3' }));

    expect(refused).toEqual({ clientId: 'c', error: 'Coupon code usage limit reached' });
    expect(await couponOf(client, 'TILL')).toMatchObject({ usageCount: 2, status: 'done' });
  });

  it('refuses coupons on a POS that does not take them', async () => {
    const { client, token, tea } = await setUp('org-cpos2', false);
    await staticCoupon(client, 'TILL');

    const checked = await app.callPos(token, '/coupons/check', {
      code: 'TILL',
      lines: [{ productId: tea.id, quantity: 1, unitPrice: 5_000 }],
    });

    expect(checked).toEqual({ status: 400, json: { message: 'This POS does not take coupons' } });
    expect(
      Saved.parse((await app.callPos(token, '/orders', { orders: [order('a', tea.id)] })).json)
        .orders[0]?.error,
    ).toBe('This POS does not take coupons');
  });
});
