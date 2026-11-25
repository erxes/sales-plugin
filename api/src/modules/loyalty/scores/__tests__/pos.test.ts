import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { customerIn, walletIn } from '../../__tests__/helpers.ts';
import { campaignIn, pointsOf } from './helpers.ts';

const app = await startApp();

afterAll(app.close);

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/** A request the API refused, with why. */
const Refused = z.object({ status: z.literal(400), json: z.object({ message: z.string() }) });

const setUp = async (orgId: string) => {
  const client = clientAs(orgId);

  const { wallet, campaign } = await campaignIn(
    client,
    10,
    {},
    { spendRules: { minBalance: null, maxShare: 50, step: null } },
  );

  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const customer = customerIn(orgId);

  const { token, paymentTypes } = await client.pos.create({
    name: 'Till',
    paymentTypes: [{ type: 'card', title: 'Card' }, { walletId: wallet.id }],
    earnCampaignId: campaign.id,
  });

  // The wallet's payment type, keyed by the wallet.
  const points = paymentTypes.find((row) => row.walletId)?.type ?? '';

  await client.loyaltyAccounts.adjust({
    ownerType: 'customer',
    ownerId: customer.id,
    walletId: wallet.id,
    points: 50,
    description: 'Start',
  });

  const push = async (...orders: unknown[]) =>
    Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

  const order = (fields: Record<string, unknown> = {}) => ({
    id: 'a',
    number: 'N-1',
    createdAt: '2026-11-14T02:00:00Z',
    paidAt: '2026-11-14T02:05:00Z',
    status: 'complete',
    cashAmount: 8_000,
    paidAmounts: [{ type: points, amount: 2_000 }],
    buyerType: 'customer',
    buyerId: customer.id,
    lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
    ...fields,
  });

  return { client, wallet, campaign, customer, token, push, order, points };
};

describe('POS order points', () => {
  it('pays with points and earns on the money paid; a repeated push changes nothing', async () => {
    const { client, wallet, customer, push, order } = await setUp('org-sp1');

    const [saved] = await push(order());

    expect(saved?.error).toBeUndefined();
    // 2_000 paid with 20 points; 10% of the 8_000 paid with money earns 8.
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50 - 20 + 8);

    await push(order({ status: 'done' }));
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(38);

    // Returned: both are given back.
    await push(order({ status: 'return' }));
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50);
  });

  it('records the office changing the payments, refusing what the rules forbid', async () => {
    const { client, wallet, customer, push, order, points } = await setUp('org-sp2');
    const [saved] = await push(order());
    const id = saved?.id ?? '';

    await client.posOrders.changePayments({
      id,
      cashAmount: 9_000,
      mobileAmount: 0,
      paidAmounts: [{ type: points, amount: 1_000 }],
    });

    // 10 points paid now, and 9 earned on the 9_000 in cash.
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50 - 10 + 9);

    await expect(
      client.posOrders.changePayments({
        id,
        cashAmount: 4_000,
        mobileAmount: 0,
        paidAmounts: [{ type: points, amount: 6_000 }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(49);
  });

  it('tells the till the buyer’s points and what the order may pay with them', async () => {
    const { customer, wallet, token, points } = await setUp('org-sp3');

    const owner = await app.callPos(token, '/loyalty/owner', {
      ownerType: 'customer',
      ownerId: customer.id,
    });

    expect(owner).toMatchObject({
      status: 200,
      json: { account: { balances: [{ walletId: wallet.id, balance: 50, pending: 0 }] } },
    });

    const limit = await app.callPos(token, '/loyalty/spend-limit', {
      ownerType: 'customer',
      ownerId: customer.id,
      paymentType: points,
      totalAmount: 6_000,
    });

    expect(limit).toEqual({
      status: 200,
      json: {
        walletName: wallet.name,
        balance: 50,
        pointValue: 100,
        step: null,
        maxAmount: 3_000,
        blocked: null,
      },
    });

    expect(
      await app.callPos(token, '/loyalty/spend-limit', {
        ownerType: 'customer',
        ownerId: customer.id,
        paymentType: 'cash',
        totalAmount: 6_000,
      }),
    ).toMatchObject({ status: 400 });
  });

  it('checks a points payment the till is about to take, writing nothing', async () => {
    const { client, customer, wallet, token, points } = await setUp('org-sp5');

    const sale = {
      ownerType: 'customer',
      ownerId: customer.id,
      paymentType: points,
      totalAmount: 6_000,
    };

    const check = (body: Record<string, unknown>) =>
      app.callPos(token, '/loyalty/spend-check', { ...sale, ...body });

    const refusal = async (body: Record<string, unknown>) =>
      Refused.parse(await check(body)).json.message;

    expect(await check({ amount: 2_000 })).toEqual({ status: 200, json: { points: 20 } });

    // Points pay half a sale at most, and no more than the 50 the customer holds.
    expect(await refusal({ amount: 4_000 })).toContain('50%');
    expect(await refusal({ totalAmount: 20_000, amount: 6_000 })).toContain('Not enough points');
    expect(await refusal({ paymentType: 'cash', amount: 1 })).toContain('not a points payment');
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50);
  });

  it('refuses a wallet its POS doesn’t take, though the buyer holds its points', async () => {
    const { client, customer, token } = await setUp('org-sp6');
    const other = await walletIn(client);

    await client.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: customer.id,
      walletId: other.id,
      points: 50,
      description: 'Start',
    });

    const sale = {
      ownerType: 'customer',
      ownerId: customer.id,
      paymentType: `loyalty_${other.id}`,
      totalAmount: 6_000,
    };

    for (const [path, body] of [
      ['/loyalty/spend-limit', sale],
      ['/loyalty/spend-check', { ...sale, amount: 1_000 }],
    ] as const) {
      expect(Refused.parse(await app.callPos(token, path, body)).json.message).toContain(
        'not a points payment of this POS',
      );
    }
  });

  it('tells the till what a sale earns before it is pushed, writing nothing', async () => {
    const { client, campaign, customer, wallet, token } = await setUp('org-sp4');
    const tea = await addProduct('org-sp4', { name: 'Green tea', price: 5_000 });

    const sale = {
      ownerType: 'customer',
      ownerId: customer.id,
      lines: [{ productId: tea.id, quantity: 2, unitPrice: 5_000, discount: 0 }],
      totalAmount: 10_000,
    };

    expect(await app.callPos(token, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: {
        earn: {
          campaignTitle: campaign.title,
          walletName: wallet.name,
          points: 10,
          skips: [],
          error: null,
        },
      },
    });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50);

    const { token: plain } = await client.pos.create({ name: 'No points' });

    expect(await app.callPos(plain, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: { earn: null },
    });
  });
});
