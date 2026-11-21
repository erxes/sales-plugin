import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { customerIn, walletIn } from './helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('loyalty wallets', () => {
  it('keeps each tier’s key through renames and reorders, and keeps removed tiers as deprecated', async () => {
    const owner = clientAs('org-lw1');
    const wallet = await walletIn(owner, { tiers: [{ name: 'Silver' }, { name: 'Gold' }] });
    const [silver, gold] = wallet.tiers;

    const renamed = await owner.loyaltyWallets.update({
      ...wallet,
      tiers: [{ key: gold?.key, name: 'Golden' }, { name: 'Platinum' }],
    });

    expect(renamed.tiers).toMatchObject([
      { key: gold?.key, name: 'Golden', order: 0 },
      { name: 'Platinum', order: 1 },
      { key: silver?.key, name: 'Silver', order: 2, deprecated: true },
    ]);

    // Listing a removed tier again by name brings it back with its key.
    const revived = await owner.loyaltyWallets.update({
      ...renamed,
      tiers: [{ name: 'silver' }, { key: gold?.key, name: 'Golden' }],
    });

    expect(revived.tiers.find((tier) => tier.key === silver?.key)).toMatchObject({ order: 0 });
    await expect(
      owner.loyaltyWallets.update({ ...revived, tiers: [{ name: 'A' }, { name: 'a' }] }),
    ).rejects.toThrow('listed twice');
  });

  it('refuses time settings that cannot hold together', async () => {
    const owner = clientAs('org-lw2');

    await expect(walletIn(owner, { expiryMode: 'calendar' })).rejects.toThrow(
      'Calendar expiry needs a monthly or yearly reset period',
    );
    await expect(walletIn(owner, { expiryMode: 'rolling' })).rejects.toThrow(
      'Rolling expiry needs a number of months',
    );
    await expect(
      walletIn(owner, { ownerType: 'user', earnSegmentId: 'vip' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('archives and restores a wallet, listing archived ones last', async () => {
    const owner = clientAs('org-lw3');
    const first = await walletIn(owner, { name: 'First' });
    const second = await walletIn(owner, { name: 'Second' });

    await owner.loyaltyWallets.archive({ id: first.id });

    expect(
      (await owner.loyaltyWallets.list({})).map(({ name, archivedAt }) => [
        name,
        Boolean(archivedAt),
      ]),
    ).toEqual([
      ['Second', false],
      ['First', true],
    ]);
    expect((await owner.loyaltyWallets.list({ archived: false })).map(({ id }) => id)).toEqual([
      second.id,
    ]);

    await owner.loyaltyWallets.restore({ id: first.id });
    expect((await owner.loyaltyWallets.get({ id: first.id })).archivedAt).toBeNull();
  });

  it('turns time settings into dates, and previews what the next reset does to accounts', async () => {
    const org = 'org-lw4';
    const owner = clientAs(org);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-03-10T12:00:00Z'));

    const wallet = await walletIn(owner, {
      tiers: [{ name: 'Silver' }, { name: 'Gold' }],
      resetPeriod: 'monthly',
      resetTierTo: 'lowest',
      expiryMode: 'calendar',
    });

    const [silver, gold] = wallet.tiers;
    const customer = customerIn(org);

    const account = await owner.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: customer.id,
      walletId: wallet.id,
      points: 70,
      description: 'x',
    });

    await owner.loyaltyAccounts.setTier({
      id: account.id,
      walletId: wallet.id,
      tier: gold?.key ?? null,
    });

    // The list counts the accounts holding a balance in each wallet: here the one member.
    expect(await owner.loyaltyWallets.list({})).toMatchObject([{ id: wallet.id, accounts: 1 }]);

    const preview = await owner.loyaltyWallets.preview({
      walletId: wallet.id,
      resetPeriod: 'monthly',
      resetTierTo: 'lowest',
      expiryMode: 'calendar',
      pendingDays: 5,
    });

    expect(preview).toMatchObject({
      timeZone: 'UTC',
      nextReset: new Date('2030-04-01T00:00:00Z'),
      earnedNowExpiresAt: new Date('2030-04-01T00:00:00Z'),
      noEarnFrom: new Date('2030-03-27T00:00:00Z'),
      pendingUntil: new Date('2030-03-15T12:00:00Z'),
      tierTo: 'lowest',
      impact: {
        accounts: 1,
        pointsCleared: 70,
        pointsKept: 0,
        tierChanges: [{ from: gold?.key, to: silver?.key, accounts: 1 }],
        total: 1,
        sampled: false,
      },
    });

    const rolling = await owner.loyaltyWallets.preview({ expiryMode: 'rolling', expiryMonths: 3 });

    expect(rolling).toMatchObject({
      nextReset: null,
      earnedNowExpiresAt: new Date('2030-06-10T12:00:00Z'),
      pendingUntil: null,
      impact: null,
    });
  });
});
