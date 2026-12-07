import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { setLoyaltyDown } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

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
});
