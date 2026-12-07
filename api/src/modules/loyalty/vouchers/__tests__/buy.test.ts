import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_EVENTS, LOYALTY_REFUND_JOB } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { auditOf, clientAs, eventsOf } from '#/test/client.ts';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { addCompany, mergeContacts } from '#/test/fake-core.ts';
import { addWallet, givePoints, loyaltyCalls } from '#/test/fake-loyalty-reads.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { movesOf, pointsOf } from '../../__tests__/helpers.ts';
import { dealOf, productsIn, voucherNow } from './dealHelpers.ts';
import { bonusCampaign, type Client, customerIn, discountCampaign } from './helpers.ts';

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

/** Core delivering the refund jobs the plugin queued, each of them; the statuses it got back. */
const refundJobs = (org: string) => deliverJobs(app, org, LOYALTY_REFUND_JOB);

interface Shop {
  /** Points one voucher costs. */
  price: number;
  /** Points the customer starts with. */
  points: number;
  /** Vouchers one owner may get; none: no limit. */
  limit?: number | null;
}

/**
 * A customer with `points` in a wallet of core's, and a campaign selling vouchers for `price` of
 * them.
 */
const shop = async (client: Client, org: string, { price, points, limit = null }: Shop) => {
  const wallet = addWallet(org);
  const ann = customerIn(org);
  const owner = { ownerType: 'customer' as const, ownerId: ann.id };

  givePoints(org, owner, wallet.id, points);

  const campaign = await client.voucherCampaigns.create(
    discountCampaign({ buyScore: price, buyWalletId: wallet.id, ownerLimit: limit }),
  );

  return { wallet, ann, campaign, owner };
};

describe('buying a voucher with points', () => {
  it('sells one voucher for its points, spent in core under the voucher', async () => {
    const org = 'org-vb1';
    const client = clientAs(org);
    const { wallet, ann, campaign, owner } = await shop(client, org, { price: 20, points: 30 });

    const bought = await client.vouchers.buy({ ...owner, campaignId: campaign.id });
    const voucher = await client.vouchers.get({ id: bought.voucherId });

    expect(voucher).toMatchObject({
      ownerId: ann.id,
      source: 'purchase',
      sourceId: bought.entryId,
      state: 'new',
    });
    expect(pointsOf(org, ann, wallet.id)).toBe(10);
    expect(loyaltyCalls(org, 'spend').map((call) => call.input)).toEqual([
      expect.objectContaining({
        walletId: wallet.id,
        points: 20,
        targetType: 'voucher',
        targetId: bought.voucherId,
      }),
    ]);

    await expect(client.vouchers.buy({ ...owner, campaignId: campaign.id })).rejects.toMatchObject({
      code: 'INSUFFICIENT_POINTS',
      message: 'There are not enough points',
    });
    expect(
      (await client.vouchers.list({ ownerType: 'customer', ownerId: ann.id })).totalCount,
    ).toBe(1);
    expect(pointsOf(org, ann, wallet.id)).toBe(10);

    const types = (await eventsOf(org)).map((event) => event.type);

    expect(types).toContain(LOYALTY_EVENTS.voucherIssued);
    expect(await auditOf(org)).toContain('sales.voucher.bought');
  });

  it('gives back the points of a voucher the campaign’s limit refuses', async () => {
    const org = 'org-vb2';
    const client = clientAs(org);

    const { wallet, ann, campaign, owner } = await shop(client, org, {
      price: 5,
      points: 30,
      limit: 1,
    });

    await client.vouchers.buy({ ...owner, campaignId: campaign.id });

    await expect(client.vouchers.buy({ ...owner, campaignId: campaign.id })).rejects.toThrow(
      'Already got 1 voucher of this campaign',
    );
    expect(pointsOf(org, ann, wallet.id)).toBe(25);
    expect(movesOf(org, ann)).toEqual([
      ['spend', -5],
      ['spend', -5],
      ['refund_spend', 5],
    ]);
  });

  it('gives back the points of a bought voucher once it is cancelled unused, once', async () => {
    const org = 'org-vb4';
    const client = clientAs(org);
    const { wallet, ann, campaign, owner } = await shop(client, org, { price: 20, points: 30 });
    const bought = await client.vouchers.buy({ ...owner, campaignId: campaign.id });

    // The purchase's own check finds the voucher held, and gives nothing back.
    expect(await refundJobs(org)).toEqual([204]);
    expect(pointsOf(org, ann, wallet.id)).toBe(10);

    await client.vouchers.cancel({ id: bought.voucherId, reason: 'Sold by mistake' });

    // A job gives them back, so core out of reach loses nothing; delivered again, it moves nothing.
    expect(pointsOf(org, ann, wallet.id)).toBe(10);
    expect(await refundJobs(org)).toEqual([204, 204]);
    expect(await refundJobs(org)).toEqual([204, 204]);
    expect(pointsOf(org, ann, wallet.id)).toBe(30);
    expect(movesOf(org, ann)).toEqual([
      ['spend', -20],
      ['refund_spend', 20],
    ]);
  });

  it('gives a merged-away buyer’s points back to the customer core kept', async () => {
    const org = 'org-vb-merged';
    const client = clientAs(org);
    const { wallet, ann, campaign, owner } = await shop(client, org, { price: 20, points: 30 });
    const bought = await client.vouchers.buy({ ...owner, campaignId: campaign.id });
    const kept = customerIn(org, 'Kept');

    // Core merges the buyer into another customer; the voucher follows the kept one.
    mergeContacts(org, 'customer', kept.id, [ann.id]);

    const merged = await deliverEvent(
      app,
      org,
      'core.customer.merged',
      { subjectId: kept.id },
      { mergedIds: [ann.id] },
    );

    expect(merged.status).toBe(204);

    await client.vouchers.cancel({ id: bought.voucherId, reason: 'Sold by mistake' });
    await refundJobs(org);

    // Core lists the merged account's spend for the kept customer, who gets the points back.
    expect(pointsOf(org, kept, wallet.id)).toBe(30);
  });

  it('refuses a campaign that sells none, or a buyer its wallet doesn’t hold', async () => {
    const org = 'org-vb3';
    const client = clientAs(org);
    const { campaign } = await shop(client, org, { price: 5, points: 30 });
    const free = await client.voucherCampaigns.create(discountCampaign({ title: 'Free' }));
    const ann = { ownerType: 'customer' as const, ownerId: customerIn(org).id };
    const mono = { ownerType: 'company' as const, ownerId: addCompany(org, 'Mono').id };

    await expect(client.vouchers.buy({ ...ann, campaignId: free.id })).rejects.toThrow(
      "Free doesn't sell vouchers for points",
    );
    await expect(client.vouchers.buy({ ...ann, campaignId: 'no-such' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.vouchers.buy({ ...mono, campaignId: campaign.id })).rejects.toMatchObject({
      code: 'OWNER_TYPE_MISMATCH',
    });
    expect((await client.vouchers.list({ ownerType: 'company' })).totalCount).toBe(0);
  });

  it('gives back no points for a bonus voucher some of whose units were used', async () => {
    const org = 'org-vb-bonus';
    const client = clientAs(org);
    const { coffee } = await productsIn(org);
    const wallet = addWallet(org);
    const ann = customerIn(org);
    const owner = { ownerType: 'customer' as const, ownerId: ann.id };

    givePoints(org, owner, wallet.id, 30);

    // Two free coffees for 20 points.
    const campaign = await client.voucherCampaigns.create(
      bonusCampaign({
        bonusProductId: coffee.id,
        bonusCount: 2,
        buyScore: 20,
        buyWalletId: wallet.id,
      }),
    );

    const { voucherId } = await client.vouchers.buy({ ...owner, campaignId: campaign.id });

    expect(pointsOf(org, ann, wallet.id)).toBe(10);

    // One free coffee on a won deal.
    const { deal, won } = await dealOf(client, ann.id, [{ productId: coffee.id, quantity: 1 }]);

    await client.deals.move({ id: deal.id, stageId: won });
    expect(await voucherNow(client, voucherId)).toMatchObject({ status: 'new', bonusUsed: 1 });

    // A member cancels what is left of it.
    await client.vouchers.cancel({ id: voucherId, reason: 'Customer asked' });
    await refundJobs(org);

    // One of its two units was used: none of the price comes back.
    expect(movesOf(org, ann)).toEqual([['spend', -20]]);
    expect(pointsOf(org, ann, wallet.id)).toBe(10);
  });
});
