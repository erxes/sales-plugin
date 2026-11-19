import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { LOYALTY_EVENTS, LOYALTY_TIMELINE } from '#/loyalty-manifest.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { balanceOf, customerIn, refund, settle, walletIn, runAt } from './helpers.ts';

const DAY = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

describe('loyalty ledger', () => {
  it('opens one account per owner on the first write, with a ten-digit number', async () => {
    const org = 'org-lg1';
    const owner = clientAs(org);
    const wallet = await walletIn(owner);
    const customer = customerIn(org);
    const add = { ownerType: 'customer' as const, ownerId: customer.id, walletId: wallet.id };

    expect(
      await owner.loyaltyAccounts.ofOwner({ ownerType: 'customer', ownerId: customer.id }),
    ).toBeNull();

    await owner.loyaltyAccounts.adjust({ ...add, points: 40, description: 'Welcome' });

    const account = await owner.loyaltyAccounts.adjust({
      ...add,
      points: 2.5,
      description: 'Again',
    });

    expect(account.number).toMatch(/^\d{10}$/);
    expect(account.balances).toMatchObject([{ walletId: wallet.id, balance: 42.5, pending: 0 }]);

    const { items } = await owner.loyaltyAccounts.list({});

    expect(items.map((item) => item.id)).toEqual([account.id]);

    const events = (await eventsOf(org)).filter(
      (event) => event.type === LOYALTY_EVENTS.pointsAdded,
    );

    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      subjectId: customer.id,
      entityType: LOYALTY_TIMELINE,
      entityId: account.id,
      summary: `added 2.5 points to ${wallet.name} (40 → 42.5)`,
    });
  });

  it('refuses spending more than the balance, and opens no account to refuse it', async () => {
    const org = 'org-lg2';
    const owner = clientAs(org);
    const wallet = await walletIn(owner);
    const customer = customerIn(org);
    const add = { ownerType: 'customer' as const, ownerId: customer.id, walletId: wallet.id };

    await expect(
      owner.loyaltyAccounts.adjust({ ...add, points: -5, description: 'Take' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      await owner.loyaltyAccounts.ofOwner({ ownerType: 'customer', ownerId: customer.id }),
    ).toBeNull();

    await owner.loyaltyAccounts.adjust({ ...add, points: 10, description: 'Give' });
    await expect(
      owner.loyaltyAccounts.adjust({ ...add, points: -11, description: 'Take' }),
    ).rejects.toThrow('not enough points');
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 10 });
  });

  it('spends the soonest-expiring points first and expires what is left of each earning', async () => {
    const org = 'org-lg3';
    const owner = clientAs(org);
    const wallet = await walletIn(owner, { expiryMode: 'rolling', expiryMonths: 1 });
    const customer = customerIn(org);
    const add = { ownerType: 'customer' as const, ownerId: customer.id, walletId: wallet.id };

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T10:00:00Z'));
    await owner.loyaltyAccounts.adjust({ ...add, points: 100, description: 'January' });
    vi.setSystemTime(new Date('2030-01-15T10:00:00Z'));
    await owner.loyaltyAccounts.adjust({ ...add, points: 50, description: 'Mid January' });
    await owner.loyaltyAccounts.adjust({ ...add, points: -120, description: 'Paid' });

    // The January points went first: nothing of them is left to expire on February 2nd, so
    // the run has nothing to do and leaves no record.
    expect(await runAt(org, new Date('2030-02-02T00:00:00Z'))).toBeNull();
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 30 });

    await runAt(org, new Date('2030-02-16T00:00:00Z'));
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 0 });

    const account = await owner.loyaltyAccounts.ofOwner({
      ownerType: 'customer',
      ownerId: customer.id,
    });

    const { items } = await owner.loyaltyAccounts.entries({ accountId: account?.id ?? '' });

    expect(items[0]).toMatchObject({
      action: 'expire',
      points: -30,
      balanceBefore: 30,
      viaType: 'period_run',
    });

    const { runs } = await owner.loyaltyWallets.runs();

    expect(runs.map(({ expired, status }) => ({ expired, status }))).toEqual([
      { expired: 1, status: 'done' },
    ]);
    expect(await runAt(org, new Date('2030-03-01T00:00:00Z'))).toBeNull();
  });

  it('holds purchase earnings for the pending days, then the period run releases them', async () => {
    const org = 'org-lg4';
    const owner = clientAs(org);
    const wallet = await walletIn(owner, { pendingDays: 7 });
    const customer = customerIn(org);

    const target = {
      walletId: wallet.id,
      owner: { ownerType: 'customer' as const, ownerId: customer.id },
      targetType: 'deal',
      targetId: 'deal-1',
    };

    await settle(org, { ...target, action: 'add', points: 50 });
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({
      balance: 0,
      pending: 50,
    });
    await expect(
      settle(org, { ...target, targetId: 'deal-2', action: 'subtract', points: 10 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    await runAt(org, new Date(Date.now() + 3 * DAY));
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({
      balance: 0,
      pending: 50,
    });

    await runAt(org, new Date(Date.now() + 8 * DAY));
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({
      balance: 50,
      pending: 0,
    });

    // A refund takes back the earning; one still pending would come out of `pending`.
    await settle(org, { ...target, targetId: 'deal-3', action: 'add', points: 20 });
    await refund(org, 'deal', 'deal-3');
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({
      balance: 50,
      pending: 0,
    });
  });

  it('keeps one standing entry per record: a repeat changes nothing, a new amount replaces it', async () => {
    const org = 'org-lg5';
    const owner = clientAs(org);
    const wallet = await walletIn(owner);
    const customer = customerIn(org);

    const target = {
      walletId: wallet.id,
      owner: { ownerType: 'customer' as const, ownerId: customer.id },
      targetType: 'deal',
      targetId: 'deal-1',
      action: 'add' as const,
    };

    const first = await settle(org, { ...target, points: 100 });
    const repeat = await settle(org, { ...target, points: 100 });

    expect(repeat?.id).toBe(first?.id);

    const replaced = await settle(org, { ...target, points: 150 });

    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 150 });

    const account = await owner.loyaltyAccounts.ofOwner({
      ownerType: 'customer',
      ownerId: customer.id,
    });

    const { items } = await owner.loyaltyAccounts.entries({ accountId: account?.id ?? '' });

    expect(
      items.map(({ action, points, replacedByEntryId }) => ({ action, points, replacedByEntryId })),
    ).toEqual([
      { action: 'add', points: 150, replacedByEntryId: null },
      { action: 'refund', points: -100, replacedByEntryId: replaced?.id },
      { action: 'add', points: 100, replacedByEntryId: null },
    ]);

    expect(await settle(org, { ...target, points: 0 })).toBeNull();
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 0 });
  });

  it('leaves debt when a refund takes back points already spent, which later earnings pay off', async () => {
    const org = 'org-lg6';
    const owner = clientAs(org);
    const wallet = await walletIn(owner);
    const customer = customerIn(org);

    const target = {
      walletId: wallet.id,
      owner: { ownerType: 'customer' as const, ownerId: customer.id },
      targetType: 'deal',
    };

    await settle(org, { ...target, targetId: 'sale', action: 'add', points: 100 });
    await settle(org, { ...target, targetId: 'paid', action: 'subtract', points: 80 });
    await refund(org, 'deal', 'sale');
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: -80 });

    await settle(org, { ...target, targetId: 'next', action: 'add', points: 100 });
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 20 });

    // Refunding the payment returns its points first, then takes back the earning.
    const refunded = await refund(org, 'deal', 'paid');

    expect(refunded.map(({ points }) => points)).toEqual([80]);
    expect(await balanceOf(owner, customer.id, wallet.id)).toMatchObject({ balance: 100 });
    await expect(
      settle(org, { ...target, targetId: 'big', action: 'subtract', points: 101 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('freezes an account with a reason: spending stops, earning stops only where the wallet says', async () => {
    const org = 'org-lg7';
    const owner = clientAs(org);
    const spendingOnly = await walletIn(owner);
    const everything = await walletIn(owner, { frozenBlocks: 'all' });
    const customer = customerIn(org);
    const add = { ownerType: 'customer' as const, ownerId: customer.id, description: 'x' };

    const account = await owner.loyaltyAccounts.adjust({
      ...add,
      walletId: spendingOnly.id,
      points: 10,
    });

    await expect(
      owner.loyaltyAccounts.freeze({ id: account.id, reason: ' ' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const frozen = await owner.loyaltyAccounts.freeze({ id: account.id, reason: 'Card lost' });

    expect(frozen).toMatchObject({
      status: 'frozen',
      frozenReason: 'Card lost',
      frozenBy: `user-${org}`,
    });
    await owner.loyaltyAccounts.adjust({ ...add, walletId: spendingOnly.id, points: 5 });
    await expect(
      owner.loyaltyAccounts.adjust({ ...add, walletId: spendingOnly.id, points: -5 }),
    ).rejects.toThrow('is frozen');
    await expect(
      owner.loyaltyAccounts.adjust({ ...add, walletId: everything.id, points: 5 }),
    ).rejects.toThrow('is frozen');

    await owner.loyaltyAccounts.unfreeze({ id: account.id });
    await owner.loyaltyAccounts.adjust({ ...add, walletId: spendingOnly.id, points: -15 });
    expect(await balanceOf(owner, customer.id, spendingOnly.id)).toMatchObject({ balance: 0 });

    const types = (await eventsOf(org)).map((event) => event.type);

    expect(types).toContain(LOYALTY_EVENTS.accountFrozen);
    expect(types).toContain(LOYALTY_EVENTS.accountUnfrozen);
  });

  it('refuses an archived wallet and a wallet of another owner type', async () => {
    const org = 'org-lg8';
    const owner = clientAs(org);
    const wallet = await walletIn(owner);
    const companies = await walletIn(owner, { ownerType: 'company' });
    const customer = customerIn(org);

    const add = {
      ownerType: 'customer' as const,
      ownerId: customer.id,
      points: 5,
      description: 'x',
    };

    await expect(
      owner.loyaltyAccounts.adjust({ ...add, walletId: companies.id }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await owner.loyaltyWallets.archive({ id: wallet.id });
    await expect(owner.loyaltyAccounts.adjust({ ...add, walletId: wallet.id })).rejects.toThrow(
      'is archived',
    );
  });

  it('shows one organisation nothing of another’s, and refuses members without the permission', async () => {
    const owner = clientAs('org-lg9');
    const other = clientAs('org-lg9b');
    const wallet = await walletIn(owner);
    const customer = customerIn('org-lg9');

    const account = await owner.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: customer.id,
      walletId: wallet.id,
      points: 5,
      description: 'x',
    });

    expect((await other.loyaltyAccounts.list({})).items).toEqual([]);
    expect(await other.loyaltyWallets.list({})).toEqual([]);
    await expect(other.loyaltyAccounts.get({ id: account.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const viewer = clientAs('org-lg9', [permission('loyalty.view')]);

    expect((await viewer.loyaltyAccounts.get({ id: account.id })).balances).toHaveLength(1);
    await expect(
      viewer.loyaltyAccounts.adjust({
        ownerType: 'customer',
        ownerId: customer.id,
        walletId: wallet.id,
        points: 5,
        description: 'x',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      viewer.loyaltyAccounts.freeze({ id: account.id, reason: 'x' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      viewer.loyaltyWallets.create({
        name: 'W',
        ownerType: 'customer',
        currencyRatio: 1,
        pointValue: 1,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
