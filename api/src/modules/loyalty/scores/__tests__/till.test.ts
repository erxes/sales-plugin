import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addProgram, givePoints } from '#/test/fake-loyalty.ts';
import { ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { tillIn } from './helpers.ts';

// While a till takes an order it asks sales what the buyer holds, may pay with points and earns;
// it can't take points without the internet. Asking writes nothing in core.

const app = await startApp();

afterAll(app.close);

/** A request the API refused, with why: its own check, or core's. */
const Refused = z.object({
  status: z.union([z.literal(400), z.literal(409)]),
  json: z.object({ message: z.string() }),
});

describe('what a till asks of loyalty', () => {
  it('tells the till the buyer’s points and what the order may pay with them', async () => {
    const { customer, program, token, points } = await tillIn('org-sp4');

    const owner = await app.callPos(token, '/loyalty/owner', ownerOf(customer));

    expect(owner).toMatchObject({
      status: 200,
      json: { balances: [{ programId: program.id, programName: program.name, balance: 50 }] },
    });

    const limit = await app.callPos(token, '/loyalty/spend-limit', {
      ...ownerOf(customer),
      paymentType: points,
      totalAmount: 6_000,
    });

    expect(limit).toEqual({
      status: 200,
      json: {
        programName: program.name,
        balance: 50,
        pointValue: 100,
        maxAmount: 3_000,
        blocked: null,
      },
    });
  });

  it('checks a payment the till is about to take, writing nothing', async () => {
    const org = 'org-sp5';
    const { customer, program, token, points } = await tillIn(org);

    const sale = {
      ...ownerOf(customer),
      paymentType: points,
      totalAmount: 6_000,
      orderClientId: 'a',
    };

    const check = (body: Record<string, unknown>) =>
      app.callPos(token, '/loyalty/spend-check', { ...sale, ...body });

    const refusal = async (body: Record<string, unknown>) =>
      Refused.parse(await check(body)).json.message;

    // Points pay half a sale at most, and no more than the 50 the customer holds.
    expect(await refusal({ amount: 4_000 })).toContain('at most 50%');
    expect(await refusal({ totalAmount: 20_000, amount: 6_000 })).toContain('Not enough points');
    expect(await refusal({ paymentType: 'cash', amount: 1 })).toContain('not a points payment');

    expect(await check({ amount: 2_000 })).toEqual({ status: 200, json: { points: 20 } });
    expect(pointsOf(org, customer, program.id)).toBe(50);
  });

  it('refuses a programme its POS doesn’t take, though the buyer holds its points', async () => {
    const org = 'org-sp6';
    const { customer, token } = await tillIn(org);
    const other = await addProgram(org);

    await givePoints(org, ownerOf(customer), other.id, 50);

    const sale = { ...ownerOf(customer), paymentType: `loyalty_${other.id}`, totalAmount: 6_000 };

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
    const org = 'org-sp7';
    const { client, campaign, customer, program, token } = await tillIn(org);
    const tea = await addProduct(org, { name: 'Green tea', price: 5_000 });

    const sale = {
      ...ownerOf(customer),
      lines: [{ productId: tea.id, quantity: 2, unitPrice: 5_000, discount: 0 }],
      totalAmount: 10_000,
    };

    expect(await app.callPos(token, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: {
        earn: {
          campaignTitle: campaign.title,
          programName: program.name,
          points: 10,
          skips: [],
          error: null,
        },
      },
    });
    expect(pointsOf(org, customer, program.id)).toBe(50);

    const { token: plain } = await client.pos.create({ name: 'No points' });

    expect(await app.callPos(plain, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: { earn: null },
    });
  });
});
