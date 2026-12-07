import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { loyaltySettlements } from '#/db/schema/loyalty.ts';
import { startApp } from '#/test/app.ts';
import { addWallet } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { movesOf, pointsOf } from '../../__tests__/helpers.ts';
import { tillWith } from './till.ts';

// A till's sale paid with points: the till is told what points may pay, and core takes the points
// as the cashier takes the payment, under the id the order takes in sales once pushed.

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

const Limit = z.object({ status: z.literal(200), json: z.object({ maxAmount: z.number() }) });

describe('a till’s sale paid with points', () => {
  it('offers what core’s quote offers when a point’s value doesn’t divide the share', async () => {
    const org = 'org-tp-share';

    // A point pays ₮3; points pay 20% of a sale at most: ₮2_000, which costs 7 points.
    const wallet = addWallet(org, {
      pointValue: 300,
      spendRules: { minBalance: null, maxShare: 20, step: null },
    });

    const { customer, token, sale, order, push, take, refusal } = await tillWith(app, org, wallet);

    const limit = async (orderClientId?: string) =>
      Limit.parse(await app.callPos(token, '/loyalty/spend-limit', { ...sale, orderClientId })).json
        .maxAmount;

    expect(await limit()).toBe(2_000);
    // 8 points pay ₮2_400: past the share.
    expect(await refusal('a', 2_400)).toContain('at most 20%');
    expect(await take('a', 2_000)).toEqual({ status: 200, json: { points: 7 } });

    const [saved] = await push(order('a', 2_000));

    expect(saved?.error).toBeUndefined();
    await settleJobs(org);

    // Core took what the till was told it may take, once, and refused nothing.
    const kept = await withOrg(org, (tx) =>
      tx.select({ error: loyaltySettlements.error }).from(loyaltySettlements),
    );

    expect(kept).toEqual([{ error: null }]);
    expect(movesOf(org, customer)).toEqual([['spend', -7]]);
    expect(pointsOf(org, customer, wallet.id)).toBe(43);

    // The order keeps what it pays, and may pay no more than the share with it.
    expect(await limit('a')).toBe(2_000);
  });

  it('keeps what an order pays within the share in whole steps', async () => {
    const org = 'org-tp-steps';

    // Points go in steps of 5 (₮1_500): the share of ₮2_000 takes one step, as 7 points aren't.
    const wallet = addWallet(org, {
      pointValue: 300,
      spendRules: { minBalance: null, maxShare: 20, step: 5 },
    });

    const { token, sale, order, push, take, refusal } = await tillWith(app, org, wallet);

    const limit = async (orderClientId?: string) =>
      Limit.parse(await app.callPos(token, '/loyalty/spend-limit', { ...sale, orderClientId })).json
        .maxAmount;

    expect(await limit()).toBe(1_500);
    expect(await refusal('a', 2_000)).toContain('multiples of 5');
    expect(await take('a', 1_500)).toEqual({ status: 200, json: { points: 5 } });
    await push(order('a', 1_500));
    await settleJobs(org);

    // The order keeps its 5 points; with them it may still pay one step, not the whole share.
    expect(await limit('a')).toBe(1_500);
  });

  it('never lets two tills take the same points', async () => {
    const org = 'org-tp-two';
    const wallet = addWallet(org);
    const { customer, order, push, take, refusal } = await tillWith(app, org, wallet);

    // One till takes 40 of the customer's 50 points as its cashier takes the payment.
    expect(await take('a', 4_000)).toEqual({ status: 200, json: { points: 40 } });
    expect(pointsOf(org, customer, wallet.id)).toBe(10);

    // Another till's sale for the same customer can't pay with them.
    expect(await refusal('b', 4_000)).toContain('not enough points');

    const [saved] = await push(order('a', 4_000));

    expect(saved?.error).toBeUndefined();
    await settleJobs(org);

    // The push names the points the till took: core spends them once.
    expect(movesOf(org, customer)).toEqual([['spend', -40]]);
    expect(pointsOf(org, customer, wallet.id)).toBe(10);
  });
});
