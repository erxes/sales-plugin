import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { loyaltyHealRuns, loyaltySettlements } from '#/db/schema/loyalty.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import {
  addWallet,
  gateLoyalty,
  loyaltyCalls,
  pointsIn,
  setLoyaltyDown,
} from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { customerIn, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn, earnRow, tableOf } from './helpers.ts';

// The record is the source of truth: the hourly healing pass restates the deals and POS orders
// changed lately, and the records gone while core still holds points for them, so a restate job
// that never landed fixes itself.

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

const heal = (orgId: string) => deliverScheduled(app, orgId, 'loyalty.heal');

describe('the loyalty healing pass', () => {
  it('earns what a deal’s lost job never did', async () => {
    const org = 'org-heal1';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    // The move's job is never delivered.
    await client.deals.move({ id: deal.id, stageId: won });
    expect(pointsOf(org, customer, wallet.id)).toBe(0);

    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // Running it again moves nothing.
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
  });

  it('earns a company’s deal its points when its jobs were lost', async () => {
    const org = 'org-heal-company';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client, org);
    const wallet = addWallet(org, { ownerType: 'company' });

    const companies = await client.scoreCampaigns.create({
      title: 'Company points',
      walletId: wallet.id,
      earnTable: tableOf([earnRow('base', 'percent', { all: 10 })]),
    });

    const { deal, won, lost, board, pipeline } = await dealIn(client, org, campaign);

    await client.scoreCampaigns.update({
      ...companies,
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

    const mono = addCompany(org, 'Mono LLC');

    // A company's sale, with no customer, is won; its points jobs never get through.
    await client.deals.update({ id: deal.id, customerId: null, companyId: mono.id });
    await client.deals.move({ id: deal.id, stageId: won });

    expect(await heal(org)).toBe(204);
    expect(pointsIn(org, { ownerType: 'company', ownerId: mono.id }, wallet.id).available).toBe(20);
  });

  it('runs one pass at a time, however often core delivers it', async () => {
    const org = 'org-heal-once';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer, tea } = await dealIn(client, org, campaign);

    // Two won deals of the customer; neither's job reaches sales.
    await client.deals.create({
      stageId: won,
      name: 'Second order',
      customerId: customer.id,
      lines: [{ productId: tea.id, quantity: 2 }],
    });
    await client.deals.move({ id: deal.id, stageId: won });

    // The pass is at core's door with the first deal it restates...
    const gate = gateLoyalty(org, (call) => call.procedure === 'settle');
    const running = heal(org);

    await gate.arrived;

    const asked = loyaltyCalls(org).length;

    // ...when core, its answer late, delivers the pass again: that delivery runs nothing.
    expect(await Promise.race([heal(org), delay(2_000).then(() => 'waiting')])).toBe(204);
    expect(loyaltyCalls(org)).toHaveLength(asked);

    gate.release();
    expect(await running).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(40);
  });

  it('takes over from a pass whose process ended', async () => {
    const org = 'org-heal-ended';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });

    // A pass began 6 minutes ago and its process ended before it finished.
    await withOrg(org, (tx) =>
      tx
        .insert(loyaltyHealRuns)
        .values({ orgId: org, runId: randomUUID(), beatAt: new Date(Date.now() - 6 * 60_000) }),
    );

    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
  });

  it('takes back what a removed deal still holds in core', async () => {
    const org = 'org-heal2';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await deliverQueued(app, org, 'loyalty.settle');
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // Removed; its job is never delivered.
    await client.deals.remove({ id: deal.id });
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);
  });

  it('waits for the next hour while core is away', async () => {
    const org = 'org-heal3';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });

    setLoyaltyDown(org, true);
    expect(await heal(org)).toBe(500);

    setLoyaltyDown(org, false);
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
  });

  // A page and one more records, each restated in core: more than the default 5 s on a busy machine.
  it(
    'reaches every record that is due in one pass, however many',
    { timeout: 30_000 },
    async () => {
      const org = 'org-heal-all';
      const wallet = addWallet(org);
      const customer = customerIn(org);

      // More deals than a page are gone from sales while core still holds what each earned.
      const gone = Array.from({ length: 501 }, () => randomUUID());

      await withOrg(org, (tx) =>
        tx.insert(loyaltySettlements).values(
          gone.map((targetId) => ({
            orgId: org,
            targetType: 'deal' as const,
            targetId,
            walletId: wallet.id,
            ...ownerOf(customer),
            direction: 'earn' as const,
            ruleRef: 'campaign',
            points: 1,
            amount: 100,
          })),
        ),
      );

      expect(await heal(org)).toBe(204);

      // Core is asked to take back what each of them earned.
      const asked = new Set(loyaltyCalls(org, 'settle').map((call) => call.input.targetId));

      expect(gone.filter((id) => !asked.has(id))).toEqual([]);
    },
  );
});
