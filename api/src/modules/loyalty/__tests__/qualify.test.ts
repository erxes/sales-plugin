import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { eventsOf } from '#/test/client.ts';
import { customerIn, refund, runAt, settle } from './helpers.ts';
import { dealIn, jobsOf, orderIn, shopIn, tieredWallet, tierNameOf } from './qualifyShop.ts';

// Tiers that follow what owners bought over time: each measure, each window, the first day
// that counts, never moving down and the daily pass. `requalify.test.ts` has a sale or points
// added requalifying their owner at once.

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

afterEach(() => {
  vi.useRealTimers();
});

const at = (iso: string) => new Date(iso);

/** The clock reads `iso` until a test moves it again. */
const clockAt = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(iso));
};

const lastLog = async (client: Awaited<ReturnType<typeof shopIn>>['client'], ownerId: string) => {
  const account = await client.loyaltyAccounts.ofOwner({ ownerType: 'customer', ownerId });
  const [log] = await client.loyaltyAccounts.tierLogs({ accountId: account?.id ?? '' });

  return log;
};

describe('tiers by what owners buy over time', () => {
  it('counts what won deals and paid POS orders took in money, for the wallet’s owners only', async () => {
    const org = 'org-tq1';
    const { client, openId, wonId, posId } = await shopIn(org);
    const ann = customerIn(org, 'Ann');
    const bold = customerIn(org, 'Bold');
    const chimeg = customerIn(org, 'Chimeg');
    const dorj = customerIn(org, 'Dorj');
    const erdene = customerIn(org, 'Erdene');

    // ₮1,000 for Silver, ₮5,000 for Gold, in the smallest unit; everyone is a Member.
    const wallet = await tieredWallet(client, [0, 100_000, 500_000]);
    const points = `loyalty_${wallet.id}`;
    const day = at('2026-03-01T10:00:00Z');

    // Ann: a ₮3,000 deal of which points paid ₮1,000, and a ₮2,500 order: ₮4,500.
    await dealIn(org, {
      stageId: wonId,
      customerId: ann.id,
      amount: 300_000,
      at: day,
      payments: { [points]: 100_000, cash: 200_000 },
    });
    await orderIn(org, { posId, buyerId: ann.id, amount: 250_000, paidAt: day });
    // Erdene: a ₮6,000 order of which points paid ₮500.
    await orderIn(org, {
      posId,
      buyerId: erdene.id,
      amount: 600_000,
      paidAt: day,
      paidAmounts: [{ type: points, amount: 50_000 }],
    });
    // Bold: ₮2,000 won; an open deal and a returned order count for nothing.
    await dealIn(org, { stageId: wonId, customerId: bold.id, amount: 200_000, at: day });
    await dealIn(org, { stageId: openId, customerId: bold.id, amount: 1_000_000, at: day });
    await orderIn(org, {
      posId,
      buyerId: bold.id,
      amount: 1_000_000,
      paidAt: day,
      status: 'return',
    });
    // Chimeg holds an account and bought nothing: the lowest tier's 0 takes everyone.
    await client.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: chimeg.id,
      walletId: wallet.id,
      points: 1,
      description: 'Welcome',
    });
    // A company's order is not the customer wallet's.
    await orderIn(org, {
      posId,
      buyerId: dorj.id,
      buyerType: 'company',
      amount: 9_000_000,
      paidAt: day,
    });

    await jobsOf(app, org)();

    expect(await tierNameOf(client, wallet, ann.id)).toBe('Silver');
    expect(await tierNameOf(client, wallet, erdene.id)).toBe('Gold');
    expect(await tierNameOf(client, wallet, bold.id)).toBe('Silver');
    expect(await tierNameOf(client, wallet, chimeg.id)).toBe('Member');
    await expect(
      client.loyaltyAccounts.ofOwner({ ownerType: 'customer', ownerId: dorj.id }),
    ).resolves.toBeNull();
    expect(await lastLog(client, ann.id)).toMatchObject({
      fromTier: null,
      viaType: 'qualification',
      viaId: wallet.id,
      viaName: 'Spent 4,500 in total',
      createdBy: `user-${org}`,
    });
  });

  it('counts purchases of the last months from each deal’s last win, and moves with the days', async () => {
    const org = 'org-tq2';

    clockAt('2030-06-15T12:00:00Z');

    const { client, wonId, posId } = await shopIn(org);
    const customer = customerIn(org);
    const work = jobsOf(app, org);

    const wallet = await tieredWallet(client, [0, 2, 3], {
      tierMeasure: 'purchases',
      tierWindow: 'rolling',
      tierWindowMonths: 12,
    });

    const sale = { stageId: wonId, customerId: customer.id, amount: 100 };

    // The window opens on 15 June 2029: the evening before is out, that morning is in.
    await dealIn(org, { ...sale, at: at('2029-06-14T23:00:00Z') });
    await dealIn(org, { ...sale, at: at('2029-06-15T01:00:00Z') });
    // Won before the window, reopened and won again inside it.
    await dealIn(org, {
      ...sale,
      at: at('2029-09-01T00:00:00Z'),
      wins: [
        { stageId: wonId, at: at('2029-01-01T00:00:00Z') },
        { stageId: wonId, at: at('2029-09-01T00:00:00Z') },
      ],
    });
    await orderIn(org, { posId, buyerId: customer.id, amount: 100, paidAt: at('2030-01-01') });

    await work();
    expect(await tierNameOf(client, wallet, customer.id)).toBe('Gold');
    expect((await lastLog(client, customer.id))?.viaName).toBe(
      'Made 3 purchases in the last 12 months',
    );

    // At the next midnight the hourly run queues the day's pass: 15 June 2029 drops out.
    await runAt(org, at('2030-06-16T00:05:00Z'));
    await work();

    expect(await tierNameOf(client, wallet, customer.id)).toBe('Silver');

    const moves = (await eventsOf(org)).filter(
      (event) => event.type === LOYALTY_EVENTS.tierChanged,
    );

    // The day's pass moves each owner on their own: "Tier changed" starts for them.
    expect(moves.map((event) => event.payload)).toMatchObject([
      { toTierName: 'Silver', direction: 'down' },
    ]);
  });

  it('keeps a calendar year’s tier through the next, unless only the year counts; never down when asked', async () => {
    const org = 'org-tq3';

    clockAt('2030-03-01T12:00:00Z');

    const { client, wonId } = await shopIn(org);
    const customer = customerIn(org);
    const work = jobsOf(app, org);
    const yearly = { tierWindow: 'calendar_year' } as const;
    const plain = await tieredWallet(client, [0, 100_000, 500_000], yearly);

    const onlyUp = await tieredWallet(client, [0, 100_000, 500_000], {
      ...yearly,
      tierOnlyUp: true,
    });

    const sale = { stageId: wonId, customerId: customer.id };

    // 2028 is too long ago; 2029 earned Gold; 2030 so far ₮500.
    await dealIn(org, { ...sale, amount: 1_000_000, at: at('2028-07-01T00:00:00Z') });
    await dealIn(org, { ...sale, amount: 600_000, at: at('2029-07-01T00:00:00Z') });
    await dealIn(org, { ...sale, amount: 50_000, at: at('2030-02-01T00:00:00Z') });

    await work();
    expect(await tierNameOf(client, plain, customer.id)).toBe('Gold');
    expect(await tierNameOf(client, onlyUp, customer.id)).toBe('Gold');
    expect((await lastLog(client, customer.id))?.viaName).toBe('Spent 6,000 in 2029');

    // 2031: 2029 is out, 2030 gave ₮500.
    clockAt('2031-01-02T12:00:00Z');
    await client.loyaltyWallets.recalculateTiers({ id: plain.id });
    await client.loyaltyWallets.recalculateTiers({ id: onlyUp.id });
    await work();

    expect(await tierNameOf(client, plain, customer.id)).toBe('Member');
    expect(await tierNameOf(client, onlyUp, customer.id)).toBe('Gold');

    const account = await client.loyaltyAccounts.ofOwner({
      ownerType: 'customer',
      ownerId: customer.id,
    });

    const [progress] = await client.loyaltyWallets.tierProgress({ accountId: account?.id ?? '' });

    // Silver takes ₮1,000 within one year: all of it this year.
    expect(progress).toMatchObject({
      walletId: plain.id,
      value: 50_000,
      current: 0,
      previous: 50_000,
      window: {
        current: { from: at('2031-01-01T00:00:00Z'), to: null },
        previous: { from: at('2030-01-01T00:00:00Z'), to: at('2031-01-01T00:00:00Z') },
      },
      next: { name: 'Silver', threshold: 100_000, remaining: 100_000 },
    });
  });

  it('counts nothing bought before the day counting starts', async () => {
    const org = 'org-tq4';
    const { client, wonId } = await shopIn(org);
    const customer = customerIn(org);

    const wallet = await tieredWallet(client, [0, 100_000, 500_000], {
      tierCountsFrom: at('2026-01-01T00:00:00Z'),
    });

    const sale = { stageId: wonId, customerId: customer.id };

    await dealIn(org, { ...sale, amount: 400_000, at: at('2025-12-31T23:00:00Z') });
    await dealIn(org, { ...sale, amount: 150_000, at: at('2026-01-02T00:00:00Z') });
    await jobsOf(app, org)();

    expect(await tierNameOf(client, wallet, customer.id)).toBe('Silver');
    expect((await lastLog(client, customer.id))?.viaName).toBe('Spent 1,500 since 2026-01-01');
  });

  it('counts the points earned into the wallet, less what was taken back', async () => {
    const org = 'org-tq5';
    const { client } = await shopIn(org);
    const customer = customerIn(org);
    const work = jobsOf(app, org);
    const wallet = await tieredWallet(client, [0, 200, 1_000], { tierMeasure: 'earned' });
    const owner = { ownerType: 'customer' as const, ownerId: customer.id };
    const change = { ...owner, walletId: wallet.id, description: 'x' };

    await work();
    await client.loyaltyAccounts.adjust({ ...change, points: 300 });
    // Spending and a purchase given back count for nothing.
    await client.loyaltyAccounts.adjust({ ...change, points: -100 });
    await settle(org, {
      walletId: wallet.id,
      owner,
      targetType: 'deal',
      targetId: 'returned',
      action: 'add',
      points: 900,
    });
    await refund(org, 'deal', 'returned');
    await client.loyaltyWallets.recalculateTiers({ id: wallet.id });
    await work();

    expect(await tierNameOf(client, wallet, customer.id)).toBe('Silver');
    expect((await lastLog(client, customer.id))?.viaName).toBe('Earned 300 points in total');
  });
});
