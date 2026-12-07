import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import {
  addWallet,
  loyaltyCalls,
  pointsIn,
  setLoyaltyDown,
  tierIn,
  tiersOf,
} from '#/test/fake-loyalty-reads.ts';
import { putView } from '#/test/fake-views.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn, earnRow, tableOf } from './helpers.ts';

// A deal's points follow it into core: a job, queued with the change, restates what the deal
// earns with core's settle once the change commits, and core retries it until it lands. A deal
// of 20_000 on a wallet of ₮1 a point: 10% of what it paid with money earns.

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

/** Core's queue delivering the restate jobs sales queued that never got through; their statuses. */
const settleJobs = (orgId: string, attempt = 1) =>
  deliverQueued(app, orgId, 'loyalty.settle', attempt);

const heal = (orgId: string) => deliverScheduled(app, orgId, 'loyalty.heal');

describe('deal points in core', () => {
  it('earns for a copy standing where deals earn, apart from the original', async () => {
    const org = 'org-sd-copy';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    const copy = await client.deals.copy({ id: deal.id });

    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(40);
    expect(
      loyaltyCalls(org, 'settle')
        .map((call) => call.input.targetId)
        .filter((id) => id === copy.id),
    ).toEqual([copy.id]);
  });

  it('earns once a move commits, restates an edit, and gives back in a refund stage', async () => {
    const org = 'org-sd1';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, open, won, lost, customer, tea } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });

    // The move queued the restate; core holds nothing until it runs.
    expect(pointsOf(org, customer, wallet.id)).toBe(0);

    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    expect(loyaltyCalls(org, 'settle').at(-1)?.input).toMatchObject({
      walletId: wallet.id,
      ...ownerOf(customer),
      targetType: 'deal',
      targetId: deal.id,
      ruleRef: campaign.id,
      direction: 'earn',
      points: 20,
      purchase: { amount: 20_000 },
    });

    // A third tea: core moves by the difference only.
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(30);

    // Back to New: what it earned stands until a refund stage.
    await client.deals.move({ id: deal.id, stageId: open });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(30);

    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);

    // Core moved by the difference each time; the move back to New wrote nothing.
    expect(movesOf(org, customer)).toEqual([
      ['earn', 20],
      ['earn', 10],
      ['reverse', -10],
      ['reverse', -20],
    ]);
  });

  it('keeps the earning queued while core is away, and earns once its retry gets through', async () => {
    const org = 'org-sd2';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    setLoyaltyDown(org, true);
    await client.deals.move({ id: deal.id, stageId: won });

    // The move saved; its jobs failed (each restates the deal as it is now), so core delivers
    // them again.
    expect((await client.deals.get({ id: deal.id })).stageId).toBe(won);
    expect(await settleJobs(org)).toEqual([500, 500]);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);

    setLoyaltyDown(org, false);
    expect(await settleJobs(org, 2)).toEqual([204, 204]);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
  });

  it('moves what a deal earned to its new customer, and gives everything back once removed', async () => {
    const org = 'org-sd3';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);
    const other = customerIn(org, 'Saraa');

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    await client.deals.update({ id: deal.id, customerId: other.id });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);
    expect(pointsOf(org, other, wallet.id)).toBe(20);

    await client.deals.remove({ id: deal.id });
    await settleJobs(org);
    expect(pointsOf(org, other, wallet.id)).toBe(0);

    // Its loyalty tab still names what stood, until the job took it back: nothing now.
    expect(movesOf(org, other)).toEqual([
      ['earn', 20],
      ['reverse', -20],
    ]);
  });

  it('earns only for a campaign’s segment, and tells why it earns nothing', async () => {
    const org = 'org-sd4';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org, 10, { earnSegmentId: 'vip' });
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);

    const loyalty = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(loyalty.earns).toMatchObject([
      { campaignId: campaign.id, points: 0, skips: [{ reason: 'not-eligible' }], error: null },
    ]);
  });

  it('sets the tier its amount reaches where a tier rule says, keeping a higher one', async () => {
    const org = 'org-sd5';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client, org);
    const { deal, won, customer, board, pipeline } = await dealIn(client, org, campaign);
    const tiered = addWallet(org, { tiers: tiersOf('Silver', 'Gold') });

    await client.loyaltyDealRules.saveTiers({
      rules: [
        {
          reach: 'specific_stages',
          boardId: board.id,
          pipelineId: pipeline.id,
          earnStageIds: [won],
          walletId: tiered.id,
          bands: [
            { tier: 'silver', min: 0, max: 50_000 },
            { tier: 'gold', min: 50_001, max: null },
          ],
          onlyUpgrade: true,
        },
      ],
    });

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsIn(org, ownerOf(customer), tiered.id).tier).toBe('silver');

    expect(loyaltyCalls(org, 'setTier').at(-1)?.input).toMatchObject({
      walletId: tiered.id,
      tier: 'silver',
      targetType: 'deal',
      targetId: deal.id,
    });

    // A member raised them to Gold in core: the deal's band never moves them down.
    tierIn(org, ownerOf(customer), tiered.id, 'gold');
    await client.deals.update({ id: deal.id, name: 'Order again' });
    await settleJobs(org);
    expect(pointsIn(org, ownerOf(customer), tiered.id).tier).toBe('gold');
  });

  it('refuses a tier rule on a wallet core moves by a measure, or one not shared with sales', async () => {
    const org = 'org-sd6';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client, org);
    const { won, board, pipeline } = await dealIn(client, org, campaign);
    const measured = addWallet(org, { tiers: tiersOf('Silver'), tierMeasure: 'spent' });
    const unshared = addWallet(org, { tiers: tiersOf('Silver'), plugins: ['ecommerce'] });

    const ruleOn = (walletId: string) => ({
      rules: [
        {
          reach: 'specific_stages' as const,
          boardId: board.id,
          pipelineId: pipeline.id,
          earnStageIds: [won],
          walletId,
          bands: [{ tier: 'silver', min: 0, max: null }],
        },
      ],
    });

    const byMeasure: unknown = expect.stringContaining('follow what owners buy');
    const notListed: unknown = expect.stringContaining('no longer lists Sales');

    await expect(client.loyaltyDealRules.saveTiers(ruleOn(measured.id))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: byMeasure,
    });

    await expect(client.loyaltyDealRules.saveTiers(ruleOn(unshared.id))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: notListed,
    });
  });

  it('keeps a first purchase’s bonus once a later deal of the customer earns', async () => {
    const org = 'org-sd-first';
    const client = clientAs(org);

    const { wallet, campaign } = await campaignIn(client, org, 10, {
      earnTable: tableOf([
        earnRow('base', 'percent', { all: 10 }),
        earnRow('bonus', 'fixed', { all: 100 }, { conditions: { firstPurchase: true } }),
      ]),
    });

    const { deal, open, won, customer, tea } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);

    // 10% of 20_000 is 20 points, and the first purchase's 100.
    expect(pointsOf(org, customer, wallet.id)).toBe(120);

    const second = await client.deals.create({
      stageId: open,
      name: 'Second order',
      customerId: customer.id,
      lines: [{ productId: tea.id, quantity: 2 }],
    });

    await client.deals.move({ id: second.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(140);

    // The hourly pass restates both deals (changed within 3 hours); nothing about them changed.
    expect(await heal(org)).toBe(204);

    expect(movesOf(org, customer)).toEqual([
      ['earn', 120],
      ['earn', 20],
    ]);
    expect(pointsOf(org, customer, wallet.id)).toBe(140);
  });

  it('earns a purchase what it earned, however its own tier rule moved the tier', async () => {
    const org = 'org-sd-tier';
    const client = clientAs(org);

    // Gold earns 20%, everyone else 10%, in a wallet whose tiers deals set.
    const { wallet, campaign } = await campaignIn(
      client,
      org,
      10,
      { earnTable: tableOf([earnRow('base', 'percent', { none: 10, silver: 10, gold: 20 })]) },
      { tiers: tiersOf('Silver', 'Gold') },
    );

    const { deal, won, customer, board, pipeline } = await dealIn(client, org, campaign);

    // The new deal's own job runs while it is still open: it earns nothing.
    await settleJobs(org);

    // A won deal of 10_000 or more makes its customer Gold.
    await client.loyaltyDealRules.saveTiers({
      rules: [
        {
          reach: 'specific_stages',
          boardId: board.id,
          pipelineId: pipeline.id,
          earnStageIds: [won],
          walletId: wallet.id,
          bands: [{ tier: 'gold', min: 10_000, max: null }],
          onlyUpgrade: true,
        },
      ],
    });

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);

    // Earned at no tier (10% of 20_000), then made Gold.
    expect(pointsIn(org, ownerOf(customer), wallet.id)).toMatchObject({
      available: 20,
      tier: 'gold',
    });

    // The hourly pass; the deal did not change.
    expect(await heal(org)).toBe(204);

    expect(movesOf(org, customer)).toEqual([['earn', 20]]);
  });

  it('keeps what a purchase earned once its customer leaves the campaign’s segment', async () => {
    const org = 'org-sd-segment';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org, 10, { earnSegmentId: 'vip' });
    const { deal, won, customer } = await dealIn(client, org, campaign);

    putView(org, 'vip', [customer.id]);
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // The customer leaves the segment; the hourly pass restates the unchanged deal.
    putView(org, 'vip', []);
    expect(await heal(org)).toBe(204);

    expect(movesOf(org, customer)).toEqual([['earn', 20]]);
  });
});
