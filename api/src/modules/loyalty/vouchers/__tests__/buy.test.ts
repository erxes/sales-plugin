import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_EVENTS, LOYALTY_REFUND_JOB } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { auditOf, clientAs, eventsOf } from '#/test/client.ts';
import { addProgram, givePoints, loyalty } from '#/test/fake-loyalty.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { movesOf, pointsOf } from '../../__tests__/helpers.ts';
import { type Client, customerIn, discountCampaign } from './helpers.ts';

// Core signs its jobs; here the token `core` stands for a valid signature.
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
 * A customer with `points` in a programme of core's, and a campaign selling vouchers for `price` of
 * them.
 */
const shop = async (client: Client, org: string, { price, points, limit = null }: Shop) => {
  const program = await addProgram(org);
  const ann = customerIn(org);
  const owner = { ownerType: 'customer' as const, ownerId: ann.id };

  await givePoints(org, owner, program.id, points);

  const campaign = await client.voucherCampaigns.create(
    discountCampaign({ buyScore: price, buyProgramId: program.id, ownerLimit: limit }),
  );

  return { program, ann, campaign, owner };
};

describe('buying a voucher with points', () => {
  it('sells one voucher for its points, spent in core under the voucher', async () => {
    const org = 'org-vb1';
    const client = clientAs(org);
    const { program, ann, campaign, owner } = await shop(client, org, { price: 20, points: 30 });

    const bought = await client.vouchers.buy({ ...owner, campaignId: campaign.id });
    const voucher = await client.vouchers.get({ id: bought.voucherId });

    expect(voucher).toMatchObject({
      ownerId: ann.id,
      source: 'purchase',
      sourceId: bought.entryId,
      state: 'new',
    });
    expect(pointsOf(org, ann, program.id)).toBe(10);
    expect(loyalty.entries(org).at(-1)).toMatchObject({
      id: bought.entryId,
      kind: 'spend',
      programId: program.id,
      amount: -20,
      targetType: 'voucher',
      targetId: bought.voucherId,
    });

    await expect(client.vouchers.buy({ ...owner, campaignId: campaign.id })).rejects.toThrow(
      'Not enough points: 10 available',
    );
    expect(
      (await client.vouchers.list({ ownerType: 'customer', ownerId: ann.id })).totalCount,
    ).toBe(1);
    expect(pointsOf(org, ann, program.id)).toBe(10);

    const types = (await eventsOf(org)).map((event) => event.type);

    expect(types).toContain(LOYALTY_EVENTS.voucherIssued);
    expect(await auditOf(org)).toContain('sales.voucher.bought');

    // The purchase's own check finds the voucher given, and gives nothing back.
    expect(await refundJobs(org)).toEqual([204, 204]);
    expect(pointsOf(org, ann, program.id)).toBe(10);
  });

  it('gives back the points of a voucher the campaign’s limit refuses, once', async () => {
    const org = 'org-vb2';
    const client = clientAs(org);

    const { program, ann, campaign, owner } = await shop(client, org, {
      price: 5,
      points: 30,
      limit: 1,
    });

    await client.vouchers.buy({ ...owner, campaignId: campaign.id });

    await expect(client.vouchers.buy({ ...owner, campaignId: campaign.id })).rejects.toThrow(
      'Already got 1 voucher of this campaign',
    );

    // The job queued with the purchase finds the points given back already.
    await refundJobs(org);
    expect(pointsOf(org, ann, program.id)).toBe(25);
    expect(movesOf(org, ann)).toEqual([
      ['adjust', 30],
      ['spend', -5],
      ['spend', -5],
      ['reverse', 5],
    ]);
  });

  it('refuses a campaign that sells none', async () => {
    const org = 'org-vb3';
    const client = clientAs(org);
    const free = await client.voucherCampaigns.create(discountCampaign({ title: 'Free' }));
    const ann = { ownerType: 'customer' as const, ownerId: customerIn(org).id };

    await expect(client.vouchers.buy({ ...ann, campaignId: free.id })).rejects.toThrow(
      "Free doesn't sell vouchers for points",
    );
    await expect(client.vouchers.buy({ ...ann, campaignId: 'no-such' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
