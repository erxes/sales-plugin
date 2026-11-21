import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { auditOf, clientAs } from '#/test/client.ts';
import { customerIn, walletIn } from './helpers.ts';
import { dealIn, jobsOf, orderIn, shopIn, tieredWallet, tierNameOf } from './qualifyShop.ts';

// The settings of tiers that follow purchases: what a save refuses, what it clears, the
// preview of unsaved settings, and recalculating on demand and on a change.
// `tierProgress.test.ts` has an account's progress to its next tier.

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

const base = {
  name: 'Status',
  ownerType: 'customer',
  currencyRatio: 100,
  pointValue: 100,
  tierMeasure: 'spent',
} as const;

const refused = (message: string) => ({ code: 'BAD_REQUEST', message });

/** Silver from 0, then Gold from `threshold`. */
const two = (threshold: number | null) => [
  { name: 'Silver', threshold: 0 },
  { name: 'Gold', threshold },
];

describe('tier qualification settings', () => {
  it('refuses thresholds that don’t rise, a rolling window without months and a reset that moves tiers', async () => {
    const client = clientAs('org-tv1');

    await expect(client.loyaltyWallets.create({ ...base, tiers: two(0) })).rejects.toMatchObject(
      refused('The "Gold" tier needs a threshold above the tier below it'),
    );
    await expect(client.loyaltyWallets.create({ ...base, tiers: two(null) })).rejects.toMatchObject(
      refused('Give the "Gold" tier a threshold'),
    );
    await expect(client.loyaltyWallets.create({ ...base, tiers: [] })).rejects.toMatchObject(
      refused('Add the tiers members reach'),
    );
    await expect(
      client.loyaltyWallets.create({ ...base, tiers: two(10), tierWindow: 'rolling' }),
    ).rejects.toMatchObject(refused('A rolling window needs a number of months'));
    await expect(
      client.loyaltyWallets.create({
        ...base,
        tiers: two(10),
        tierWindow: 'rolling',
        tierWindowMonths: 121,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.loyaltyWallets.create({
        ...base,
        tiers: two(10),
        resetPeriod: 'yearly',
        resetTierTo: 'lowest',
      }),
    ).rejects.toMatchObject(
      refused('Tiers that follow purchases stay at a reset: keep each account’s tier'),
    );

    // The lowest tier's blank is 0, which everyone reaches.
    const wallet = await client.loyaltyWallets.create({
      ...base,
      tiers: [
        { name: 'Silver', threshold: null },
        { name: 'Gold', threshold: 500 },
      ],
      tierWindow: 'rolling',
      tierWindowMonths: 6,
      tierCountsFrom: at('2026-01-01T00:00:00Z'),
      tierOnlyUp: true,
    });

    expect(wallet).toMatchObject({
      tierMeasure: 'spent',
      tierWindow: 'rolling',
      tierWindowMonths: 6,
      tierCountsFrom: at('2026-01-01T00:00:00Z'),
      tierOnlyUp: true,
    });
    expect(wallet.tiers.map((tier) => tier.threshold)).toEqual([0, 500]);

    // Back to sales rules: the qualification settings and thresholds go.
    const cleared = await client.loyaltyWallets.update({
      ...base,
      id: wallet.id,
      tierMeasure: null,
      tiers: wallet.tiers.map(({ key, name }) => ({ key, name, threshold: 7 })),
      tierWindow: 'rolling',
      tierWindowMonths: 6,
      tierOnlyUp: true,
    });

    expect(cleared).toMatchObject({
      tierMeasure: null,
      tierWindow: 'lifetime',
      tierWindowMonths: null,
      tierCountsFrom: null,
      tierOnlyUp: false,
    });
    expect(cleared.tiers.map((tier) => tier.threshold)).toEqual([undefined, undefined]);
  });

  it('refuses a measure while deal tier rules, a POS or an assignment set the wallet’s tiers', async () => {
    const client = clientAs('org-tv2');
    const wallet = await walletIn(client, { tiers: [{ name: 'Silver' }, { name: 'Gold' }] });
    const [silver] = wallet.tiers;
    const bands = [{ tier: silver?.key ?? '', min: 0, max: null }];

    const qualify = () =>
      client.loyaltyWallets.update({
        ...base,
        id: wallet.id,
        tiers: wallet.tiers.map(({ key, name, order }) => ({ key, name, threshold: order * 100 })),
      });

    await client.loyaltyDealRules.saveTiers({
      rules: [{ reach: 'every_board', earnProbability: 'won', walletId: wallet.id, bands }],
    });
    await expect(qualify()).rejects.toMatchObject(
      refused(
        'Deal tier rules set this wallet’s tiers. Remove them before tiers follow purchases.',
      ),
    );

    await client.loyaltyDealRules.saveTiers({ rules: [] });

    const till = await client.pos.create({
      name: 'Front till',
      earnTier: { walletId: wallet.id, bands, onlyUpgrade: false },
    });

    await expect(qualify()).rejects.toMatchObject(
      refused(
        'POS "Front till" sets this wallet’s tiers. Clear its tier before tiers follow purchases.',
      ),
    );

    await client.pos.remove({ id: till.id });

    const gift = {
      title: 'Silver for VIPs',
      ownerType: 'customer' as const,
      audience: 'owners' as const,
      ownerIds: [customerIn('org-tv2').id],
      reward: 'tier' as const,
      walletId: wallet.id,
      tier: silver?.key ?? null,
    };

    const assignment = await client.loyaltyAssignments.create(gift);

    // Until archived it may run, even once finished; archived, it never gives tiers again.
    await expect(qualify()).rejects.toMatchObject(
      refused(
        'Assignment "Silver for VIPs" gives this wallet’s tiers. Archive it before tiers follow purchases.',
      ),
    );

    await client.loyaltyAssignments.archive({ id: assignment.id });
    await expect(qualify()).resolves.toMatchObject({ tierMeasure: 'spent' });
    await expect(client.loyaltyAssignments.create(gift)).rejects.toMatchObject(
      refused('Status’s tiers follow purchases, so an assignment can’t give them'),
    );

    // And the other way: once measured, neither sets its tiers.
    await expect(
      client.loyaltyDealRules.saveTiers({
        rules: [{ reach: 'every_board', earnProbability: 'won', walletId: wallet.id, bands }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.pos.create({
        name: 'Back till',
        earnTier: { walletId: wallet.id, bands, onlyUpgrade: false },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('previews how many owners each tier would hold under unsaved settings, with the window', async () => {
    const org = 'org-tv3';

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at('2030-06-15T12:00:00Z'));

    const { client, wonId, posId } = await shopIn(org);
    const wallet = await walletIn(client, { tiers: [{ name: 'Silver' }, { name: 'Gold' }] });
    const [silver, gold] = wallet.tiers;
    const ann = customerIn(org, 'Ann');
    const bold = customerIn(org, 'Bold');
    const chimeg = customerIn(org, 'Chimeg');
    const dorj = customerIn(org, 'Dorj');

    const day = at('2030-01-10T00:00:00Z');

    await dealIn(org, { stageId: wonId, customerId: ann.id, amount: 50_000, at: day });
    await dealIn(org, { stageId: wonId, customerId: bold.id, amount: 150_000, at: day });
    await orderIn(org, { posId, buyerId: chimeg.id, amount: 600_000, paidAt: day });
    await client.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: dorj.id,
      walletId: wallet.id,
      points: 1,
      description: 'Welcome',
    });

    const settings = {
      walletId: wallet.id,
      ownerType: 'customer',
      tierMeasure: 'spent',
      tierWindow: 'rolling',
      tierWindowMonths: 12,
    } as const;

    const tiers = [
      { key: silver?.key, name: 'Silver', threshold: 100_000 },
      { key: gold?.key, name: 'Gold', threshold: 500_000 },
      { name: 'Platinum', threshold: 1_000_000 },
    ];

    await expect(client.loyaltyWallets.previewTiers({ ...settings, tiers })).resolves.toEqual({
      timeZone: 'UTC',
      window: { current: { from: at('2029-06-15T00:00:00Z'), to: null }, previous: null },
      tiers: [1, 1, 0],
      untiered: 2,
      total: 4,
      sampled: false,
    });

    // Nothing was saved or moved.
    expect(await tierNameOf(client, wallet, bold.id)).toBeNull();
    await expect(
      client.loyaltyWallets.previewTiers({
        ...settings,
        tiers: [tiers[1] ?? { name: 'x' }, tiers[0] ?? { name: 'y' }],
      }),
    ).rejects.toMatchObject(refused('The "Silver" tier needs a threshold above the tier below it'));
  });

  it('recalculates on demand and when the thresholds change, as the member who asked', async () => {
    const org = 'org-tv4';
    const { client, wonId } = await shopIn(org);
    const customer = customerIn(org);
    const work = jobsOf(app, org);
    const plain = await walletIn(client, { tiers: [{ name: 'Member' }] });

    await expect(client.loyaltyWallets.recalculateTiers({ id: plain.id })).rejects.toMatchObject(
      refused(`${plain.name}’s tiers don’t follow purchases`),
    );

    const wallet = await tieredWallet(client, [0, 100_000, 500_000]);

    await work();
    await dealIn(org, {
      stageId: wonId,
      customerId: customer.id,
      amount: 150_000,
      at: at('2026-02-01'),
    });
    expect(await tierNameOf(client, wallet, customer.id)).toBeNull();

    await expect(client.loyaltyWallets.recalculateTiers({ id: wallet.id })).resolves.toEqual({
      queued: true,
    });
    await work();
    expect(await tierNameOf(client, wallet, customer.id)).toBe('Silver');
    expect(await auditOf(org)).toContain('sales.loyalty_wallet.tiers_recalculated');

    // Silver now takes ₮2,000: saving requalifies everyone.
    await client.loyaltyWallets.update({
      ...base,
      id: wallet.id,
      name: wallet.name,
      tiers: wallet.tiers.map(({ key, name, threshold }) => ({
        key,
        name,
        threshold: name === 'Silver' ? 200_000 : (threshold ?? null),
      })),
    });
    await work();
    expect(await tierNameOf(client, wallet, customer.id)).toBe('Member');
  });
});
