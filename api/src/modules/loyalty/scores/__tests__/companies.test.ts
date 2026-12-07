import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_ACTIONS } from '#/loyalty-manifest.ts';
import { runAction } from '#/modules/automations/actions.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { addWallet, pointsIn } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { movesOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn, earnRow, tableOf } from './helpers.ts';

// A deal's company holds the points of a company wallet: the deal earns them for its company, as
// it earns a customer wallet's for its customer. A deal of 20_000 earning 10%.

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

/** A company wallet and a campaign earning 10% in it. */
const companyCampaignIn = async (client: ReturnType<typeof clientAs>, orgId: string) => {
  const wallet = addWallet(orgId, { ownerType: 'company' });

  const campaign = await client.scoreCampaigns.create({
    title: 'Company points',
    walletId: wallet.id,
    earnTable: tableOf([earnRow('base', 'percent', { all: 10 })]),
  });

  return { wallet, campaign };
};

describe('a deal’s company’s points', () => {
  it('keeps what an automation earned a deal’s company beside what its customer earns', async () => {
    const org = 'org-co-auto';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const companies = await companyCampaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);
    const mono = addCompany(org, 'Mono LLC');
    const company = { ownerType: 'company' as const, ownerId: mono.id };

    await client.deals.update({ id: deal.id, companyId: mono.id });
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // "When a deal is won, earn loyalty points": core runs the step for the deal's company.
    const output = await runAction(
      { orgId: org, userId: 'automation-owner', automationId: 'auto-1', runId: 'run-1' },
      LOYALTY_ACTIONS.earnPoints,
      'run-1:step-1',
      {
        input: { campaignId: companies.campaign.id, dealId: deal.id },
        context: { subject: { type: 'company', id: mono.id } },
      },
    );

    expect(output).toEqual({ points: 20 });

    // The hourly pass restates the deal, which changed within 3 hours.
    expect(await heal(org)).toBe(204);

    expect(pointsIn(org, company, companies.wallet.id).available).toBe(20);
    expect(movesOf(org, customer)).toEqual([['earn', 20]]);
  });

  it('earns a company wallet’s campaign for the deal’s company where its stage earns', async () => {
    const org = 'org-co-rule';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const companies = await companyCampaignIn(client, org);
    const { deal, won, lost, customer, board, pipeline } = await dealIn(client, org, campaign);
    const mono = addCompany(org, 'Mono LLC');
    const company = { ownerType: 'company' as const, ownerId: mono.id };

    // The company campaign earns where the customer one does, and takes back where it does.
    await client.scoreCampaigns.update({
      ...companies.campaign,
      dealRules: [
        {
          reach: 'specific_stages',
          boardId: board.id,
          pipelineId: pipeline.id,
          earnStageIds: [won],
          refundStageIds: [lost],
        },
      ],
    });

    await client.deals.update({ id: deal.id, companyId: mono.id });
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);

    expect(pointsOf(org, customer, wallet.id)).toBe(20);
    expect(pointsIn(org, company, companies.wallet.id).available).toBe(20);

    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);

    expect(pointsOf(org, customer, wallet.id)).toBe(0);
    expect(pointsIn(org, company, companies.wallet.id).available).toBe(0);
  });
});
