import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { givePoints, lapsePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// Points past their expiry, as core treats them: no read counts them, no payment takes them, and
// the next write on the balance expires them first. A deal of 20_000 on a wallet of ₮1 a point
// earning 10% in its Won stage.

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

/** A customer's deal and 50 points in the wallet it pays with. */
const setUp = async (org: string) => {
  const client = clientAs(org);
  const { wallet, campaign } = await campaignIn(client, org, 10);
  const deal = await dealIn(client, org, campaign);

  givePoints(org, ownerOf(deal.customer), wallet.id, 50);

  return { client, wallet, ...deal };
};

describe('points past their expiry', () => {
  it('offers none of them, and a deal can’t pay with them', async () => {
    const org = 'org-ex1';
    const { client, wallet, deal, customer, points } = await setUp(org);

    // The 50 points pass their expiry; 10 given since have not.
    lapsePoints(org, ownerOf(customer), wallet.id);
    givePoints(org, ownerOf(customer), wallet.id, 10);

    const limit = await client.loyaltyPoints.spendLimit({
      ...ownerOf(customer),
      walletId: wallet.id,
      totalAmount: 20_000,
    });

    expect(limit).toMatchObject({ balance: 10, maxAmount: 1_000, blocked: null });

    await expect(
      client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_POINTS' });

    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });

    // Core expired the 50 before it took the deal's 10.
    expect(pointsOf(org, customer, wallet.id)).toBe(0);
    expect(movesOf(org, customer)).toEqual([
      ['expire', -50],
      ['spend', -10],
    ]);
  });

  it('takes back what a lost deal earned without debt when those points expired', async () => {
    const org = 'org-ex2';
    const { client, wallet, deal, won, lost, customer } = await setUp(org);

    await client.deals.update({ id: deal.id, payments: { cash: 20_000 } });
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(70);

    lapsePoints(org, ownerOf(customer), wallet.id);
    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);

    // The 20 it earned expired with the rest: taking them back moves nothing, and nothing is owed.
    expect(pointsOf(org, customer, wallet.id)).toBe(0);
    expect(movesOf(org, customer)).toEqual([
      ['earn', 20],
      ['expire', -50],
      ['expire', -20],
      ['reverse', 0],
    ]);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([]);
  });

  it('gives a lost deal’s points back onto their lots, so those past expiry stay gone', async () => {
    const org = 'org-ex3';
    const { client, wallet, deal, lost, customer, points } = await setUp(org);

    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    lapsePoints(org, ownerOf(customer), wallet.id);
    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);

    expect(pointsOf(org, customer, wallet.id)).toBe(0);
    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['expire', -20],
      ['refund_spend', 30],
    ]);
  });
});
