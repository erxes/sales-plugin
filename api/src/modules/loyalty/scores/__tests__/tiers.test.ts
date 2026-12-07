import { setTimeout as delay } from 'node:timers/promises';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { gateLoyalty, pointsIn, tierIn, tiersOf } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { ownerOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// The tier a deal's tier rule sets in core: set once per tier the deal sets, never over a tier a
// member set by hand since, and never over one a concurrent restate just raised.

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

const heal = (orgId: string) => deliverScheduled(app, orgId, 'loyalty.heal');

/** Core delivers one deal's restate job now, as it would beside another; its status. */
const settleNow = (orgId: string, dealId: string) =>
  deliverScheduled(app, orgId, 'loyalty.settle', { targetType: 'deal', targetId: dealId });

/** A deal of 20_000 in a wallet of Silver and Gold, whose won stage sets the tier by `bands`. */
const tieredDeal = async (
  orgId: string,
  bands: { tier: string; min: number; max: number | null }[],
  onlyUpgrade: boolean,
) => {
  const client = clientAs(orgId);

  const { wallet, campaign } = await campaignIn(
    client,
    orgId,
    10,
    {},
    {
      tiers: tiersOf('Silver', 'Gold'),
    },
  );

  const made = await dealIn(client, orgId, campaign);

  await client.loyaltyDealRules.saveTiers({
    rules: [
      {
        reach: 'specific_stages',
        boardId: made.board.id,
        pipelineId: made.pipeline.id,
        earnStageIds: [made.won],
        walletId: wallet.id,
        bands,
        onlyUpgrade,
      },
    ],
  });

  return { ...made, client, wallet };
};

describe('a deal’s tier in core', () => {
  it('leaves a tier a member set by hand when the hourly pass restates the deal', async () => {
    const org = 'org-tr-hand';
    const bands = [{ tier: 'gold', min: 10_000, max: null }];
    const { client, deal, won, customer, wallet } = await tieredDeal(org, bands, false);

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsIn(org, ownerOf(customer), wallet.id).tier).toBe('gold');

    // A member puts the customer in Silver in core; the hourly pass restates the unchanged deal.
    tierIn(org, ownerOf(customer), wallet.id, 'silver');
    expect(await heal(org)).toBe(204);

    expect(pointsIn(org, ownerOf(customer), wallet.id).tier).toBe('silver');
  });

  it('keeps a higher tier a member sets while a deal’s tier is on its way to core', async () => {
    const org = 'org-tr-member';
    const bands = [{ tier: 'silver', min: 0, max: null }];
    const { client, deal, won, customer, wallet } = await tieredDeal(org, bands, true);

    await client.deals.move({ id: deal.id, stageId: won });

    // The deal's Silver waits at core's door while a member puts the customer in Gold.
    const gate = gateLoyalty(org, (call) => call.procedure === 'setTier');
    const settled = settleNow(org, deal.id);

    await gate.arrived;
    tierIn(org, ownerOf(customer), wallet.id, 'gold');
    gate.release();

    expect(await settled).toBe(204);
    expect(pointsIn(org, ownerOf(customer), wallet.id).tier).toBe('gold');
  });

  it('keeps the higher tier when two deals’ restates set tiers at once', async () => {
    const org = 'org-tr-race';

    const bands = [
      { tier: 'silver', min: 0, max: 30_000 },
      { tier: 'gold', min: 30_001, max: null },
    ];

    const { client, deal, open, won, customer, tea, wallet } = await tieredDeal(org, bands, true);

    // A second deal of the customer's, of 40_000: it makes them Gold, the first only Silver.
    const big = await client.deals.create({
      stageId: open,
      name: 'Big order',
      customerId: customer.id,
      lines: [{ productId: tea.id, quantity: 4 }],
    });

    await client.deals.move({ id: deal.id, stageId: won });
    await client.deals.move({ id: big.id, stageId: won });

    // The first deal's job reads no tier, and its Silver waits at core's door while the second's
    // job runs.
    const gate = gateLoyalty(
      org,
      (call) => call.procedure === 'setTier' && call.input.targetId === deal.id,
    );

    const first = settleNow(org, deal.id);

    await gate.arrived;

    const second = settleNow(org, big.id);

    await Promise.race([second, delay(300)]);
    gate.release();

    expect(await Promise.all([first, second])).toEqual([204, 204]);
    expect(pointsIn(org, ownerOf(customer), wallet.id).tier).toBe('gold');
  });
});
