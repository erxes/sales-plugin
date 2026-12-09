import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { balanceIn, setTierByHand, tiersOf } from '#/test/fake-loyalty.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { ownerOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// The tier a deal's tier rule sets in a programme without thresholds: set once per tier the deal
// sets, never over a tier a member set by hand since, and with `onlyUpgrade` never lowered.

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

const pointsJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.points');

/** A deal of 20_000 in a programme of Silver and Gold, whose won stage sets the tier by `bands`. */
const tieredDeal = async (
  orgId: string,
  bands: { tier: string; min: number; max: number | null }[],
  onlyUpgrade: boolean,
) => {
  const client = clientAs(orgId);

  const { program, campaign } = await campaignIn(
    client,
    orgId,
    10,
    {},
    { tiers: tiersOf('Silver', 'Gold') },
  );

  const made = await dealIn(client, orgId, campaign);

  await client.loyaltyDealRules.saveTiers({
    rules: [
      {
        reach: 'specific_stages',
        boardId: made.board.id,
        pipelineId: made.pipeline.id,
        earnStageIds: [made.won],
        programId: program.id,
        bands,
        onlyUpgrade,
      },
    ],
  });

  return { ...made, client, program };
};

describe('a deal’s tier in core', () => {
  it('sets the tier its amount reaches once won, and leaves one a member set by hand since', async () => {
    const org = 'org-st1';

    const { client, program, deal, won, customer, tea } = await tieredDeal(
      org,
      [
        { tier: 'silver', min: 0, max: 24_999 },
        { tier: 'gold', min: 25_000, max: null },
      ],
      false,
    );

    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);
    expect(balanceIn(org, ownerOf(customer), program.id).tier).toBe('silver');

    await setTierByHand(org, ownerOf(customer), program.id, 'gold');

    // A note on the deal restates it: the band is the same, so the member's tier stands.
    await client.deals.update({ id: deal.id, description: 'Gift wrap' });
    await pointsJobs(org);
    expect(balanceIn(org, ownerOf(customer), program.id).tier).toBe('gold');

    // Two teas more reach Gold's band; then a member lowers it, and an edit within the band
    // leaves it.
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await pointsJobs(org);
    await setTierByHand(org, ownerOf(customer), program.id, 'silver');
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await pointsJobs(org);
    expect(balanceIn(org, ownerOf(customer), program.id).tier).toBe('silver');
  });

  it('keeps a higher tier where the rule only raises it', async () => {
    const org = 'org-st2';

    const { program, client, deal, won, customer } = await tieredDeal(
      org,
      [{ tier: 'silver', min: 0, max: null }],
      true,
    );

    await setTierByHand(org, ownerOf(customer), program.id, 'gold');
    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);

    expect(balanceIn(org, ownerOf(customer), program.id).tier).toBe('gold');
  });
});
