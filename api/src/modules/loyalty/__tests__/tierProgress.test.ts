import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { customerIn } from './helpers.ts';
import { dealIn, jobsOf, shopIn, tieredWallet } from './qualifyShop.ts';

// An account's progress to its next tier where tiers follow purchases, and who may read it.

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

describe('tier progress', () => {
  it('shows an account’s progress to its next tier, to its organisation and readers only', async () => {
    const org = 'org-tv5';

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at('2030-06-15T12:00:00Z'));

    const { client, wonId } = await shopIn(org);
    const customer = customerIn(org);

    const wallet = await tieredWallet(client, [0, 100_000, 500_000], {
      tierWindow: 'rolling',
      tierWindowMonths: 12,
    });

    const [, silver, gold] = wallet.tiers;

    await dealIn(org, {
      stageId: wonId,
      customerId: customer.id,
      amount: 420_000,
      at: at('2030-01-01'),
    });
    await jobsOf(app, org)();

    const account = await client.loyaltyAccounts.ofOwner({
      ownerType: 'customer',
      ownerId: customer.id,
    });

    const accountId = account?.id ?? '';

    expect(await client.loyaltyWallets.tierProgress({ accountId })).toEqual([
      {
        walletId: wallet.id,
        walletName: wallet.name,
        measure: 'spent',
        tierWindow: 'rolling',
        tierWindowMonths: 12,
        window: { current: { from: at('2029-06-15T00:00:00Z'), to: null }, previous: null },
        value: 420_000,
        current: 420_000,
        previous: null,
        tier: silver?.key,
        reached: silver?.key,
        next: { key: gold?.key, name: 'Gold', threshold: 500_000, remaining: 80_000 },
      },
    ]);

    await expect(
      clientAs('org-tv5-other').loyaltyWallets.tierProgress({ accountId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const seller = clientAs(org, [permission('deal.manage')]);

    await expect(seller.loyaltyWallets.tierProgress({ accountId })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs(org, [permission('loyalty.view')]).loyaltyWallets.recalculateTiers({
        id: wallet.id,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
