import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { clientAs, listFilter } from '#/test/client.ts';
import { customerIn, walletIn } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn, pointsOf } from './helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('points views, buying coupons and held earnings', () => {
  it('sums what deals moved, apart from what recalculations changed, and opens a sum', async () => {
    const org = 'org-sv1';
    const client = clientAs(org);
    const { campaign } = await campaignIn(client);
    const { deal, won, tea, pipeline } = await dealIn(client, org, campaign.id);

    await client.deals.move({ id: deal.id, stageId: won });
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });

    const scope = { source: 'deal' as const };
    const insights = await client.loyaltyPoints.insights(scope);

    // Earned 20, then recalculated to 30: a reversal of 20 and a replacement of 30.
    expect(insights.totals).toEqual([{ action: 'add', total: 20, count: 1 }]);
    expect(insights.summary).toMatchObject({
      earned: 20,
      recalculatedEarned: 10,
      net: 30,
      entryCount: 3,
      sourceCount: 1,
      ownerCount: 1,
    });
    expect(insights.byGroup).toMatchObject([{ id: pipeline.id, earned: 20, net: 30 }]);
    expect(insights.topSources).toEqual([
      { id: deal.id, name: 'Order', groupName: 'Pipeline', earned: 30, net: 30 },
    ]);
    expect(insights.topEarners).toMatchObject([{ ownerType: 'customer', earned: 30 }]);

    const recalculated = await client.loyaltyPoints.list({ ...scope, kind: 'recalculated' });

    expect(recalculated.items.map((item) => item.points).toSorted((a, b) => a - b)).toEqual([
      -20, 30,
    ]);
    expect(recalculated.totalCount).toBe(2);

    const timezone = 'Asia/Ulaanbaatar';
    const timeline = await client.loyaltyPoints.timeline({ ...scope, interval: 'day', timezone });
    const today = timeline.buckets.at(-1);

    expect(timeline.buckets).toHaveLength(30);
    expect(today).toMatchObject({ earned: 20, net: 30, cumulative: 30 });

    const ofToday = await client.loyaltyPoints.list({
      ...scope,
      period: { interval: 'day', timezone, key: today?.key ?? '' },
    });

    expect(ofToday.totalCount).toBe(3);

    const ofOtherPipeline = await client.loyaltyPoints.list({
      ...scope,
      filter: listFilter([{ path: 'subject.groupId', op: 'eq', value: 'elsewhere' }]),
    });

    expect(ofOtherPipeline.totalCount).toBe(0);
    expect((await clientAs('org-sv2').loyaltyPoints.list(scope)).totalCount).toBe(0);
  });

  it('sells a coupon code for points, both or neither', async () => {
    const org = 'org-sv3';
    const client = clientAs(org);
    const wallet = await walletIn(client);
    const customer = customerIn(org);
    const owner = { ownerType: 'customer' as const, ownerId: customer.id };
    const day = 24 * 60 * 60 * 1000;

    const campaign = await client.couponCampaigns.create({
      title: 'Spring',
      kind: 'percent',
      value: 10,
      startDate: new Date(Date.now() - day),
      endDate: new Date(Date.now() + day),
      buyScore: 30,
      buyWalletId: wallet.id,
    });

    await client.loyaltyAccounts.adjust({
      ...owner,
      walletId: wallet.id,
      points: 50,
      description: 'Start',
    });

    const bought = await client.coupons.buy({ ...owner, campaignId: campaign.id });

    expect(bought.code).toMatch(/\S+/);
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(20);

    await expect(client.coupons.buy({ ...owner, campaignId: campaign.id })).rejects.toThrow(
      'not enough points',
    );
    expect((await client.coupons.list({})).items.map((coupon) => coupon.code)).toEqual([
      bought.code,
    ]);

    const free = await client.couponCampaigns.create({
      title: 'Free',
      kind: 'percent',
      value: 5,
      startDate: new Date(Date.now() - day),
      endDate: new Date(Date.now() + day),
    });

    await expect(client.coupons.buy({ ...owner, campaignId: free.id })).rejects.toThrow(
      "Free doesn't sell codes for points",
    );
    await expect(
      client.couponCampaigns.create({
        title: 'No wallet',
        kind: 'percent',
        value: 5,
        startDate: new Date(Date.now() - day),
        endDate: new Date(Date.now() + day),
        buyScore: 5,
      }),
    ).rejects.toThrow('Choose the wallet whose points buy a code');
  });

  it('holds back an earning that would wait past the next reset', async () => {
    const org = 'org-sv4';
    const client = clientAs(org);

    const { campaign } = await campaignIn(
      client,
      10,
      {},
      {
        resetPeriod: 'monthly',
        expiryMode: 'calendar',
        pendingDays: 20,
      },
    );

    const customer = customerIn(org);

    const preview = (at: string) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(at));

      return client.scoreCampaigns.earnPreview({
        ownerType: 'customer',
        ownerId: customer.id,
        rules: [{ campaignId: campaign.id }],
        purchase: { totalAmount: 10_000, paidAmount: 10_000, items: [] },
        target: { targetType: 'pos_order', targetId: 'order-1' },
      });
    };

    expect(await preview('2026-11-02T04:00:00Z')).toMatchObject([{ points: 10, skips: [] }]);
    expect(await preview('2026-11-25T04:00:00Z')).toMatchObject([
      { points: 0, skips: [{ reason: 'held-past-reset' }] },
    ]);
  });
});
