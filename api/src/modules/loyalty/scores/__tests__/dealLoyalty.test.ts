import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addWallet, editWallet, givePoints, tiersOf } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { ownerOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// A deal of 20_000 on a wallet of ₮1 a point, earning 10% in Won and giving back in Lost: its
// loyalty tab tells what it stands at in core, and what its stages would earn or set.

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

describe('a deal’s loyalty', () => {
  it('tells what Won earns before it is won, then what the deal stands at in core', async () => {
    const org = 'org-dl1';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, lost } = await dealIn(client, org, campaign);

    expect(await client.loyaltyPoints.ofDeal({ dealId: deal.id })).toMatchObject({
      customerId: deal.customerId,
      standing: [],
      earns: [
        {
          campaignId: campaign.id,
          campaignTitle: campaign.title,
          walletId: wallet.id,
          walletName: wallet.name,
          stageIds: [won],
          points: 20,
          skips: [],
          error: null,
        },
      ],
      refundStageIds: [lost],
      tiers: [],
    });

    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);

    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([
      expect.objectContaining({
        walletId: wallet.id,
        walletName: wallet.name,
        direction: 'earn',
        campaignId: campaign.id,
        campaignTitle: campaign.title,
        points: 20,
        amount: 20_000,
        error: null,
      }),
    ]);

    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([]);
  });

  it('says when a payment’s wallet is no longer shared with sales', async () => {
    const org = 'org-dl2';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, customer, points } = await dealIn(client, org, campaign);

    givePoints(org, ownerOf(customer), wallet.id, 50);
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });

    // A member takes sales off the wallet in core; the deal then pays less with it.
    editWallet(org, wallet.id, { plugins: [] });
    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });
    await settleJobs(org);

    const notListed: unknown = expect.stringContaining('no longer lists Sales');

    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([
      expect.objectContaining({
        walletId: wallet.id,
        walletName: null,
        direction: 'spend',
        campaignId: null,
        points: 30,
        amount: 3_000,
        error: notListed,
      }),
    ]);
  });

  it('earns nothing without a customer, and shows the tier its amount sets', async () => {
    const org = 'org-dl3';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client, org);
    const { deal, won, board, pipeline } = await dealIn(client, org, campaign);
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
            { tier: 'silver', min: 0, max: 9_999 },
            { tier: 'gold', min: 10_000, max: null },
          ],
        },
      ],
    });

    await client.deals.update({ id: deal.id, customerId: null });

    expect(await client.loyaltyPoints.ofDeal({ dealId: deal.id })).toMatchObject({
      customerId: null,
      earns: [{ campaignId: campaign.id, points: null, error: null }],
      tiers: [
        {
          walletId: tiered.id,
          walletName: tiered.name,
          stageIds: [won],
          tier: 'gold',
          tierName: 'Gold',
          onlyUpgrade: false,
        },
      ],
    });
  });

  it('keeps a deal’s loyalty to those who may see the deal', async () => {
    const org = 'org-dl4';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client, org);
    const { deal } = await dealIn(client, org, campaign);

    await expect(
      clientAs('org-dl4-other').loyaltyPoints.ofDeal({ dealId: deal.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      clientAs(org, ['sales.deal.view']).loyaltyPoints.ofDeal({ dealId: deal.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
