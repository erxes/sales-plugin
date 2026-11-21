import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { campaignIn, dealIn } from './helpers.ts';

// A deal of 20_000 on a wallet of 100 a point, earning 10% in Won and giving back in Lost.

describe('a deal’s loyalty', () => {
  it('tells what Won earns before it is won, then what the deal earned and gave back', async () => {
    const org = 'org-dl1';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client);
    const { deal, won, lost } = await dealIn(client, org, campaign);

    const before = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(before).toMatchObject({
      customerId: deal.customerId,
      entries: [],
      tierLogs: [],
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
    await client.deals.move({ id: deal.id, stageId: lost });

    const after = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(after.entries.map((entry) => [entry.action, entry.points, entry.walletName])).toEqual([
      ['add', 20, wallet.name],
      ['refund', -20, wallet.name],
    ]);
    expect(after.entries[0]?.campaignTitle).toBe(campaign.title);
  });

  it('earns nothing without a customer, and shows the tier its amount sets', async () => {
    const org = 'org-dl2';
    const client = clientAs(org);

    const { wallet, campaign } = await campaignIn(
      client,
      10,
      {},
      { tiers: [{ name: 'Silver' }, { name: 'Gold' }] },
    );

    const { deal, won, board, pipeline } = await dealIn(client, org, campaign);
    const [silver, gold] = wallet.tiers;

    const stages = {
      reach: 'specific_stages' as const,
      boardId: board.id,
      pipelineId: pipeline.id,
    };

    await client.loyaltyDealRules.saveTiers({
      rules: [
        {
          ...stages,
          earnStageIds: [won],
          walletId: wallet.id,
          bands: [
            { tier: silver?.key ?? '', min: 0, max: 9_999 },
            { tier: gold?.key ?? '', min: 10_000, max: null },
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
          walletId: wallet.id,
          stageIds: [won],
          tier: gold?.key,
          tierName: 'Gold',
          onlyUpgrade: false,
        },
      ],
    });
  });

  it('keeps a deal’s loyalty to those who may see the deal', async () => {
    const org = 'org-dl3';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client);
    const { deal } = await dealIn(client, org, campaign);

    await expect(
      clientAs('org-dl3-other').loyaltyPoints.ofDeal({ dealId: deal.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      clientAs(org, ['sales.deal.view']).loyaltyPoints.ofDeal({ dealId: deal.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
