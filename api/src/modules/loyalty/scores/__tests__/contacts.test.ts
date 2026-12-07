import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { removeContact } from '#/test/fake-core.ts';
import { givePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// What core's contact events do to the points deals and POS orders stand at: a deleted contact
// leaves them as they are. A deal of 20_000 on a wallet of ₮1 a point earning 10%.

// Core signs its jobs and events; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
    verifyCoreEvent: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return sdk.DeliveredEvent.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const settleJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.settle');

const heal = (orgId: string) => deliverScheduled(app, orgId, 'loyalty.heal');

describe('points when core changes a deal’s contact', () => {
  it('keeps what a deal was paid with points when core deletes its customer', async () => {
    const org = 'org-cn-deleted';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org, 10);
    const { deal, won, customer, points } = await dealIn(client, org, campaign);

    givePoints(org, ownerOf(customer), wallet.id, 50);

    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);

    // 30 paid, 10% of the 17_000 paid with money earned.
    expect(pointsOf(org, customer, wallet.id)).toBe(50 - 30 + 17);

    removeContact(org, 'customer', customer.id);
    expect(
      (await deliverEvent(app, org, 'core.customer.deleted', { subjectId: customer.id })).status,
    ).toBe(204);
    await settleJobs(org);

    // The hourly pass sees the deal changed, and leaves its points as they stand too.
    expect(await heal(org)).toBe(204);

    // The deal stands, won and paid with 3_000 of points.
    expect((await client.deals.get({ id: deal.id })).payments).toMatchObject({
      [points]: 3_000,
    });

    // Core keeps the account; a customer restored from the trash gets it back as it is.
    expect(movesOf(org, customer).filter(([kind]) => kind === 'refund_spend')).toEqual([]);
  });
});
