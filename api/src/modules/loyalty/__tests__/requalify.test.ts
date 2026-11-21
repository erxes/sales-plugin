import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { eventsOf } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { customerIn } from './helpers.ts';
import { dealIn, jobsOf, shopIn, tieredWallet, tierNameOf } from './qualifyShop.ts';

// Tiers that follow purchases requalify an owner at once: a deal won, moved back, given to
// another or removed; a POS order paid or returned; points added where earned points count.

/** What the till's push answers: each order saved, or why not. */
const Pushed = z.object({
  orders: z.array(z.object({ id: z.string().optional(), error: z.string().optional() })),
});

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

describe('requalifying a sale’s owner at once', () => {
  it('requalifies a deal’s customers as it is won, moved back, given to another and removed', async () => {
    const org = 'org-tq6';
    const { client, openId, wonId } = await shopIn(org);
    const ann = customerIn(org, 'Ann');
    const bold = customerIn(org, 'Bold');
    const wallet = await tieredWallet(client, [null, 100_000, 500_000]);

    const tiers = async () => [
      await tierNameOf(client, wallet, ann.id),
      await tierNameOf(client, wallet, bold.id),
    ];

    await jobsOf(app, org)();

    const id = await dealIn(org, {
      stageId: openId,
      customerId: ann.id,
      amount: 150_000,
      at: new Date(),
    });

    // Won, Ann's ₮1,500 reaches Silver, in the deal's name and the member's who moved it.
    await client.deals.move({ id, stageId: wonId });
    expect(await tiers()).toEqual(['Silver', null]);
    expect(await client.loyaltyAccounts.tierLogs({ targetId: id })).toMatchObject([
      {
        createdBy: `user-${org}`,
        targetType: 'deal',
        targetName: 'Sale',
        viaType: 'qualification',
      },
    ]);

    const account = await client.loyaltyAccounts.ofOwner({
      ownerType: 'customer',
      ownerId: ann.id,
    });

    // "Tier changed" starts for the owner; the deal's timeline shows it too.
    expect(
      (await eventsOf(org))
        .filter((event) => event.type === LOYALTY_EVENTS.tierChanged)
        .map((event) => event.entityId),
    ).toEqual([account?.id, id]);

    // Saved again with nothing new to count, it moves nothing.
    await client.deals.update({ id, description: 'Gift wrapped' });
    expect(await client.loyaltyAccounts.tierLogs({ targetId: id })).toHaveLength(1);

    // Given to Bold, it counts for Bold instead.
    await client.deals.update({ id, customerId: bold.id });
    expect(await tiers()).toEqual(['Member', 'Silver']);

    // Moved back, or won again and removed, it counts for nobody.
    await client.deals.move({ id, stageId: openId });
    expect(await tiers()).toEqual(['Member', 'Member']);
    await client.deals.move({ id, stageId: wonId });
    expect(await tiers()).toEqual(['Member', 'Silver']);
    await client.deals.remove({ id });
    expect(await tiers()).toEqual(['Member', 'Member']);
  });

  it('requalifies a POS order’s buyer when the till pushes it paid, and returned', async () => {
    const org = 'org-tq7';
    const { client } = await shopIn(org);
    const customer = customerIn(org);
    const wallet = await tieredWallet(client, [null, 100_000, 500_000]);
    const tea = await addProduct(org, { name: 'Tea', price: 150_000 });
    const { token } = await client.pos.create({ name: 'Front' });

    await jobsOf(app, org)();

    const push = async (status: 'complete' | 'return') => {
      const order = {
        id: 'a',
        number: 'N-7',
        createdAt: '2026-11-14T02:00:00Z',
        paidAt: '2026-11-14T02:05:00Z',
        status,
        cashAmount: 150_000,
        buyerType: 'customer',
        buyerId: customer.id,
        lines: [{ productId: tea.id, name: 'Tea', quantity: 1, unitPrice: 150_000 }],
      };

      const { json } = await app.callPos(token, '/orders', { orders: [order] });

      return Pushed.parse(json).orders[0]?.id ?? '';
    };

    const orderId = await push('complete');

    expect(await tierNameOf(client, wallet, customer.id)).toBe('Silver');
    expect(await client.loyaltyAccounts.tierLogs({ targetId: orderId })).toMatchObject([
      { targetType: 'pos_order', targetName: 'POS #N-7', viaType: 'qualification' },
    ]);

    await push('return');
    expect(await tierNameOf(client, wallet, customer.id)).toBe('Member');
  });

  it('requalifies at once on points added by hand where earned points count, not where money does', async () => {
    const org = 'org-tq8';
    const { client } = await shopIn(org);
    const customer = customerIn(org);
    const earned = await tieredWallet(client, [null, 200, 1_000], { tierMeasure: 'earned' });
    const spent = await tieredWallet(client, [null, 200, 1_000]);
    const owner = { ownerType: 'customer' as const, ownerId: customer.id };

    await jobsOf(app, org)();
    await client.loyaltyAccounts.adjust({
      ...owner,
      walletId: earned.id,
      points: 300,
      description: 'Welcome',
    });
    await client.loyaltyAccounts.adjust({
      ...owner,
      walletId: spent.id,
      points: 300,
      description: 'Welcome',
    });

    expect(await tierNameOf(client, earned, customer.id)).toBe('Silver');
    // Where money spent counts, points leave the tier as it was.
    expect(await tierNameOf(client, spent, customer.id)).toBeNull();
  });
});
