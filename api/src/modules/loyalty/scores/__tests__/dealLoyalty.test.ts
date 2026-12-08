import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProgram, editProgram, givePoints, tiersOf } from '#/test/fake-loyalty.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { ownerOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// A deal of 20_000 on a programme of ₮1 a point, earning 10% in Won and giving back in Lost: its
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

const pointsJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.points');

describe('a deal’s loyalty', () => {
  it('tells what Won earns before it is won, then what the deal stands at in core', async () => {
    const org = 'org-dl1';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, lost } = await dealIn(client, org, campaign);

    expect(await client.loyaltyPoints.ofDeal({ dealId: deal.id })).toMatchObject({
      owner: { ownerType: 'customer', ownerId: deal.customerId },
      standing: [],
      earns: [
        {
          campaignId: campaign.id,
          campaignTitle: campaign.title,
          programId: program.id,
          programName: program.name,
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
    await pointsJobs(org);

    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([
      expect.objectContaining({
        programId: program.id,
        programName: program.name,
        kind: 'earn',
        campaignId: campaign.id,
        campaignTitle: campaign.title,
        points: 20,
        amount: 20_000,
      }),
    ]);

    await client.deals.move({ id: deal.id, stageId: lost });
    await pointsJobs(org);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([]);
  });

  it('shows what the deal pays with points, by programme', async () => {
    const org = 'org-dl2';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, customer, points } = await dealIn(client, org, campaign);

    await givePoints(org, ownerOf(customer), program.id, 50);
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });

    // A member takes sales off the programme in core: the payment stands, without its name.
    await editProgram(org, program.id, { plugins: [] });

    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([
      expect.objectContaining({
        programId: program.id,
        programName: null,
        kind: 'spend',
        campaignId: null,
        points: 30,
        amount: 3_000,
      }),
    ]);
  });

  it('earns nothing without a customer or company, and shows the tier its amount sets', async () => {
    const org = 'org-dl3';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client, org);
    const { deal, won, board, pipeline } = await dealIn(client, org, campaign);
    const tiered = await addProgram(org, { tiers: tiersOf('Silver', 'Gold') });

    await client.loyaltyDealRules.saveTiers({
      rules: [
        {
          reach: 'specific_stages',
          boardId: board.id,
          pipelineId: pipeline.id,
          earnStageIds: [won],
          programId: tiered.id,
          bands: [
            { tier: 'silver', min: 0, max: 9_999 },
            { tier: 'gold', min: 10_000, max: null },
          ],
        },
      ],
    });

    await client.deals.update({ id: deal.id, customerId: null });

    expect(await client.loyaltyPoints.ofDeal({ dealId: deal.id })).toMatchObject({
      owner: null,
      earns: [{ campaignId: campaign.id, points: null, error: null }],
      tiers: [
        {
          programId: tiered.id,
          programName: tiered.name,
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
