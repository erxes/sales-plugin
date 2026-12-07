import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { mergeContacts, removeContact } from '#/test/fake-core.ts';
import { accountStatus, givePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// What core's contact events do to the points deals and POS orders stand at: a deleted contact
// leaves them as they are; merged ones follow the kept contact. A deal of 20_000 on a wallet of
// ₮1 a point earning 10%.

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

  it('takes back what a merged-away customer’s deal earned from the kept one when it is lost', async () => {
    const org = 'org-cn-merged';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org, 10);
    const { deal, won, lost, customer, points } = await dealIn(client, org, campaign);

    givePoints(org, ownerOf(customer), wallet.id, 50);

    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(50 - 30 + 17);

    // Core merges the customer into another: its points move there, and its account closes.
    const kept = customerIn(org, 'Kept');

    mergeContacts(org, 'customer', kept.id, [customer.id]);
    expect(pointsOf(org, kept, wallet.id)).toBe(37);

    // The sale is lost before sales hears of the merge: core refuses the closed account.
    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);

    const refused = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(refused.standing.map((row) => row.error)).toEqual([
      expect.stringContaining('closed'),
      expect.stringContaining('closed'),
    ]);

    const merged = await deliverEvent(
      app,
      org,
      'core.customer.merged',
      { subjectId: kept.id },
      { mergedIds: [customer.id] },
    );

    expect(merged.status).toBe(204);
    await settleJobs(org);

    // Its points payment comes back and its earning goes, from the kept customer.
    expect((await client.deals.get({ id: deal.id })).customerId).toBe(kept.id);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([]);
    expect(pointsOf(org, kept, wallet.id)).toBe(50);
  });

  it('pays with no points of a customer core froze by merging a frozen one into them', async () => {
    const org = 'org-cn-frozen';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org, 10);
    const { deal, won, customer, points } = await dealIn(client, org, campaign);
    const frozen = customerIn(org, 'Frozen');

    givePoints(org, ownerOf(customer), wallet.id, 50);
    givePoints(org, ownerOf(frozen), wallet.id, 10);
    accountStatus(org, ownerOf(frozen), 'frozen');

    // Core merges the frozen customer into the deal's: the kept account is frozen now.
    mergeContacts(org, 'customer', customer.id, [frozen.id]);

    const merged = await deliverEvent(
      app,
      org,
      'core.customer.merged',
      { subjectId: customer.id },
      { mergedIds: [frozen.id] },
    );

    expect(merged.status).toBe(204);

    await expect(
      client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_FROZEN' });

    // It still earns, as frozen accounts do in a wallet that blocks spending only.
    await client.deals.update({ id: deal.id, payments: { cash: 20_000 } });
    await client.deals.move({ id: deal.id, stageId: won });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(80);

    // A member unfreezes it in core; then points pay again.
    accountStatus(org, ownerOf(customer), 'active');
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    expect(pointsOf(org, customer, wallet.id)).toBe(50);
  });
});
