import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_ACTIONS, LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { runAction } from '#/modules/automations/actions.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { addSegment } from '#/test/fake-core.ts';
import { balanceOf, customerIn, walletIn, runAt } from './helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

const tierEvents = async (org: string) =>
  (await eventsOf(org))
    .filter(
      (event) =>
        event.type === LOYALTY_EVENTS.tierChanged || event.type === LOYALTY_EVENTS.tierReset,
    )
    .map((event) => ({ type: event.type, payload: event.payload }));

/** A list filter with one rule. */
const rule = (path: string, value: string) =>
  JSON.stringify({ match: 'all', rules: [{ path, op: 'eq', value }] });

describe('loyalty tiers and resets', () => {
  it('sets a tier by hand, logs who moved it and starts "Tier changed"', async () => {
    const org = 'org-lt1';
    const owner = clientAs(org);
    const wallet = await walletIn(owner, { tiers: [{ name: 'Silver' }, { name: 'Gold' }] });
    const [silver, gold] = wallet.tiers;
    const customer = customerIn(org);

    const account = await owner.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: customer.id,
      walletId: wallet.id,
      points: 1,
      description: 'x',
    });

    await owner.loyaltyAccounts.setTier({
      id: account.id,
      walletId: wallet.id,
      tier: gold?.key ?? null,
    });
    await owner.loyaltyAccounts.setTier({
      id: account.id,
      walletId: wallet.id,
      tier: gold?.key ?? null,
    });
    await owner.loyaltyAccounts.setTier({
      id: account.id,
      walletId: wallet.id,
      tier: silver?.key ?? null,
    });

    await expect(
      owner.loyaltyAccounts.setTier({ id: account.id, walletId: wallet.id, tier: 'nope' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const logs = await owner.loyaltyAccounts.tierLogs({ accountId: account.id });

    expect(
      logs.map(({ fromTier, toTier, direction, createdBy }) => ({
        fromTier,
        toTier,
        direction,
        createdBy,
      })),
    ).toEqual([
      { fromTier: gold?.key, toTier: silver?.key, direction: 'down', createdBy: `user-${org}` },
      { fromTier: null, toTier: gold?.key, direction: 'up', createdBy: `user-${org}` },
    ]);
    expect(await tierEvents(org)).toMatchObject([
      {
        type: LOYALTY_EVENTS.tierChanged,
        payload: { toTier: gold?.key, toTierName: 'Gold', direction: 'up' },
      },
      { type: LOYALTY_EVENTS.tierChanged, payload: { toTierName: 'Silver', direction: 'down' } },
    ]);
  });

  it('resets a calendar wallet at the new period, keeping what a late run finds earned since', async () => {
    const org = 'org-lt2';
    const owner = clientAs(org);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-10T12:00:00Z'));

    const wallet = await walletIn(owner, {
      tiers: [{ name: 'Silver' }, { name: 'Gold' }],
      resetPeriod: 'monthly',
      resetTierTo: 'lowest',
      expiryMode: 'calendar',
    });

    const [silver, gold] = wallet.tiers;
    const customer = customerIn(org);

    const add = {
      ownerType: 'customer' as const,
      ownerId: customer.id,
      walletId: wallet.id,
      description: 'x',
    };

    const account = await owner.loyaltyAccounts.adjust({ ...add, points: 100 });

    await owner.loyaltyAccounts.setTier({
      id: account.id,
      walletId: wallet.id,
      tier: gold?.key ?? null,
    });

    // The run comes late: 30 points were earned in February before it.
    vi.setSystemTime(new Date('2030-02-01T00:10:00Z'));
    await owner.loyaltyAccounts.adjust({ ...add, points: 30 });

    expect(await runAt(org, new Date('2030-02-01T02:05:00Z'))).not.toBeNull();
    expect(await balanceOf(owner, customer.id, wallet.id)).toEqual({
      balance: 30,
      pending: 0,
      tier: silver?.key,
    });

    // Each account goes through a period once.
    expect(await runAt(org, new Date('2030-02-01T03:05:00Z'))).toBeNull();

    const { runs } = await owner.loyaltyWallets.runs();

    expect(runs).toMatchObject([{ reset: 1, failed: 0, status: 'done' }]);

    // A reset moves everyone at once: its own event, so "Tier changed" automations do not start.
    expect((await tierEvents(org)).map(({ type }) => type)).toEqual([
      LOYALTY_EVENTS.tierChanged,
      LOYALTY_EVENTS.tierReset,
    ]);

    const { items } = await owner.loyaltyAccounts.entries({ accountId: account.id });

    expect(items[0]).toMatchObject({
      action: 'reset',
      points: -100,
      viaType: 'period_run',
      viaName: wallet.name,
    });
  });

  it('gives fixed points from an automation once per run step, to segment members only', async () => {
    const org = 'org-lt3';
    const owner = clientAs(org);
    const open = await walletIn(owner);
    const vip = await walletIn(owner, { earnSegmentId: 'view-vip' });
    const member = customerIn(org);
    const stranger = customerIn(org, 'Dorj');

    addSegment(org, 'view-vip', [member.id]);

    const caller = {
      orgId: org,
      userId: 'automation-owner',
      automationId: 'auto-1',
      runId: 'run-1',
    };

    const give = (walletId: string, customerId: string, key: string) =>
      runAction(caller, LOYALTY_ACTIONS.givePoints, key, {
        input: { walletId, points: '25', description: '' },
        context: { subject: { type: 'customer', id: customerId } },
      });

    const first = await give(open.id, member.id, 'run-1:step-1');

    expect(await give(open.id, member.id, 'run-1:step-1')).toEqual(first);
    expect(first).toMatchObject({ points: 25, balance: 25 });
    expect(await balanceOf(owner, member.id, open.id)).toMatchObject({ balance: 25 });

    expect(await give(vip.id, stranger.id, 'run-2:step-1')).toEqual({
      skipped: 'not-eligible',
      points: 0,
    });
    expect(await give(vip.id, member.id, 'run-3:step-1')).toMatchObject({ points: 25 });

    await expect(
      runAction(caller, LOYALTY_ACTIONS.givePoints, 'run-4:step-1', {
        input: { walletId: open.id, points: '5' },
      }),
    ).rejects.toThrow('customer or company');
  });

  it('sets the tier whose amount band holds the purchase, keeping a higher tier when asked', async () => {
    const org = 'org-lt4';
    const owner = clientAs(org);
    const wallet = await walletIn(owner, { tiers: [{ name: 'Silver' }, { name: 'Gold' }] });
    const [silver, gold] = wallet.tiers;
    const customer = customerIn(org);
    const caller = { orgId: org, userId: 'automation-owner' };

    const bands = JSON.stringify([
      { tier: gold?.key, min: 100_000 },
      { tier: silver?.key, min: 0, max: 100_000 },
    ]);

    const run = (key: string, totalAmount: string, keepHigherTier = 'false') =>
      runAction(caller, LOYALTY_ACTIONS.setTier, key, {
        input: { walletId: wallet.id, tier: '', bands, totalAmount, keepHigherTier },
        context: { subject: { type: 'customer', id: customer.id } },
      });

    // Where the bands meet, the higher tier wins.
    expect(await run('k1', '100000')).toMatchObject({ changed: true, toTier: gold?.key });
    expect(await run('k2', '500', 'true')).toMatchObject({ changed: false, toTier: gold?.key });
    expect(await run('k3', '500')).toMatchObject({ changed: true, toTier: silver?.key });
    expect(await run('k4', '')).toEqual({ changed: false, skipped: 'no-amount' });
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ tier: silver?.key });

    const choices = await clientAs(org).loyaltyWallets.list({});

    expect(choices).toHaveLength(1);
  });

  it('finds accounts by number, by the owner’s name in core, and by wallet and tier', async () => {
    const org = 'org-lt5';
    const owner = clientAs(org);
    const wallet = await walletIn(owner, { tiers: [{ name: 'Gold' }] });
    const [gold] = wallet.tiers;
    const bat = customerIn(org, 'Bat');
    const dorj = customerIn(org, 'Dorj');

    const add = {
      ownerType: 'customer' as const,
      walletId: wallet.id,
      points: 1,
      description: 'x',
    };

    const batAccount = await owner.loyaltyAccounts.adjust({ ...add, ownerId: bat.id });
    const dorjAccount = await owner.loyaltyAccounts.adjust({ ...add, ownerId: dorj.id });

    await owner.loyaltyAccounts.setTier({
      id: dorjAccount.id,
      walletId: wallet.id,
      tier: gold?.key ?? null,
    });

    const ids = async (input: Parameters<typeof owner.loyaltyAccounts.list>[0]) =>
      (await owner.loyaltyAccounts.list(input)).items.map(({ id }) => id);

    expect(await ids({ search: batAccount.number })).toEqual([batAccount.id]);
    expect(await ids({ search: 'dor' })).toEqual([dorjAccount.id]);
    expect(await ids({ search: 'nobody' })).toEqual([]);

    expect(await ids({ filter: rule('subject.tier', `${wallet.id}:${gold?.key}`) })).toEqual([
      dorjAccount.id,
    ]);
    expect(await ids({ filter: rule('subject.tier', `${wallet.id}:none`) })).toEqual([
      batAccount.id,
    ]);
    expect(
      (await owner.loyaltyAccounts.list({ filter: rule('subject.walletId', wallet.id) }))
        .totalCount,
    ).toBe(2);
  });
});
