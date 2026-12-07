import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { loyaltySettlements } from '#/db/schema/loyalty.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addWallet, givePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';

// A till's sale paid with points: the till is told what points may pay, checks the payment
// before it takes it, and core takes the points the push names.

// Core signs each job; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const settleJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.settle');

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

const Limit = z.object({ status: z.literal(200), json: z.object({ maxAmount: z.number() }) });

/** A request the API refused, with why. */
const Refused = z.object({ status: z.literal(400), json: z.object({ message: z.string() }) });

/** A till taking `wallet`'s points; the customer holds 50 of them. */
const tillWith = async (orgId: string, wallet: { id: string }) => {
  const client = clientAs(orgId);
  const customer = customerIn(orgId);

  givePoints(orgId, ownerOf(customer), wallet.id, 50);

  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });

  const { token, paymentTypes } = await client.pos.create({
    name: 'Till',
    paymentTypes: [{ type: 'card', title: 'Card' }, { walletId: wallet.id }],
  });

  const points = paymentTypes.find((row) => row.walletId)?.type ?? '';

  /** A paid sale of two teas, `paid` of it with points and the rest in cash. */
  const order = (id: string, paid: number) => ({
    id,
    number: `N-${id}`,
    createdAt: '2026-11-14T02:00:00Z',
    paidAt: '2026-11-14T02:05:00Z',
    status: 'complete',
    cashAmount: 10_000 - paid,
    paidAmounts: [{ type: points, amount: paid }],
    buyerType: 'customer',
    buyerId: customer.id,
    lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
  });

  const push = async (...orders: unknown[]) =>
    Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

  const sale = { ...ownerOf(customer), paymentType: points, totalAmount: 10_000 };

  return { customer, token, sale, order, push };
};

describe('a till’s sale paid with points', () => {
  it('offers no more than core takes when a point’s value doesn’t divide the share', async () => {
    const org = 'org-tp-share';

    // A point pays ₮3; points pay 20% of a sale at most: ₮2_000 would cost 7 points, worth ₮2_100.
    const wallet = addWallet(org, {
      pointValue: 300,
      spendRules: { minBalance: null, maxShare: 20, step: null },
    });

    const { customer, token, sale, order, push } = await tillWith(org, wallet);

    const { maxAmount } = Limit.parse(await app.callPos(token, '/loyalty/spend-limit', sale)).json;

    expect(maxAmount).toBe(1_800);

    expect(await app.callPos(token, '/loyalty/spend-check', { ...sale, amount: 1_800 })).toEqual({
      status: 200,
      json: { points: 6 },
    });

    const refused = Refused.parse(
      await app.callPos(token, '/loyalty/spend-check', { ...sale, amount: 2_000 }),
    );

    expect(refused.json.message).toContain('at most 1800');

    const [saved] = await push(order('a', maxAmount));

    expect(saved?.error).toBeUndefined();
    await settleJobs(org);

    // Core took what the till was told it may take, and refused nothing.
    const kept = await withOrg(org, (tx) =>
      tx.select({ error: loyaltySettlements.error }).from(loyaltySettlements),
    );

    expect(kept).toEqual([{ error: null }]);
    expect(movesOf(org, customer)).toEqual([['spend', -6]]);
    expect(pointsOf(org, customer, wallet.id)).toBe(44);
  });
});
