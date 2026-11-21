import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { balanceOf, walletIn } from '../../__tests__/helpers.ts';
import { customersIn, drain, pointsTo, segmentOf } from './helpers.ts';

// Assignments and tiers: a tier reward raises owners and keeps a higher tier, and points given
// raise tiers that follow earned points.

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

type Client = ReturnType<typeof clientAs>;

const awardsOf = async (client: Client, assignmentId: string) =>
  (await client.loyaltyAssignments.awards({ assignmentId, limit: 100 })).items;

const reasonOf = (awards: { ownerId: string; reason: string | null }[], ownerId: string) =>
  awards.find((award) => award.ownerId === ownerId)?.reason;

describe('loyalty assignments and tiers', () => {
  it('raises owners to the tier and keeps a higher one', async () => {
    const org = 'org-ar4';
    const client = clientAs(org);
    const wallet = await walletIn(client, { tiers: [{ name: 'Silver' }, { name: 'Gold' }] });
    const [silver, gold] = wallet.tiers;
    const [fresh, inSilver, inGold] = customersIn(org, 3);

    const holding = async (ownerId: string, tier: string | undefined) => {
      const account = await client.loyaltyAccounts.adjust({
        ownerType: 'customer',
        ownerId,
        walletId: wallet.id,
        points: 1,
        description: 'Start',
      });

      await client.loyaltyAccounts.setTier({
        id: account.id,
        walletId: wallet.id,
        tier: tier ?? null,
      });
    };

    await holding(inSilver?.id ?? '', silver?.key);
    await holding(inGold?.id ?? '', gold?.key);

    const { id } = await client.loyaltyAssignments.create({
      title: 'Silver for all',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: [fresh?.id ?? '', inSilver?.id ?? '', inGold?.id ?? ''],
      reward: 'tier',
      walletId: wallet.id,
      tier: silver?.key ?? null,
    });

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    const awards = await awardsOf(client, id);

    expect(awards.find((award) => award.ownerId === fresh?.id)).toMatchObject({
      status: 'awarded',
      tier: silver?.key,
    });
    expect(reasonOf(awards, inSilver?.id ?? '')).toBe('Already in Silver');
    expect(reasonOf(awards, inGold?.id ?? '')).toBe('Keeps the higher tier Gold');
    expect(await balanceOf(client, fresh?.id ?? '', wallet.id)).toMatchObject({
      tier: silver?.key,
    });
    expect(await balanceOf(client, inGold?.id ?? '', wallet.id)).toMatchObject({
      tier: gold?.key,
    });

    const raised = (await eventsOf(org)).filter(
      (event) => event.type === LOYALTY_EVENTS.tierChanged && event.subjectId === fresh?.id,
    );

    // The timeline names the assignment, as it does for points.
    expect(raised.map((event) => event.summary)).toEqual([
      `moved ${wallet.name} tier up from no tier to Silver (Silver for all)`,
    ]);
  });

  it('raises the tiers of a wallet whose tiers follow earned points, once its points are given', async () => {
    const org = 'org-ar8';
    const client = clientAs(org);

    const wallet = await walletIn(client, {
      tiers: [
        { name: 'Member', threshold: null },
        { name: 'Silver', threshold: 200 },
        { name: 'Gold', threshold: 1_000 },
      ],
      tierMeasure: 'earned',
    });

    const silver = wallet.tiers.find((tier) => tier.name === 'Silver');
    const customers = customersIn(org, 2);
    const segment = segmentOf(org, customers);
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, wallet.id));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    for (const customer of customers) {
      expect(await balanceOf(client, customer.id, wallet.id)).toEqual({
        balance: 500,
        pending: 0,
        tier: silver?.key,
      });
    }
  });
});
