import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addWallet, loyaltyCalls, pointsIn, tierIn, tiersOf } from '#/test/fake-loyalty-reads.ts';
import { ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { customersIn, drain, pointsTo, segmentOf } from './helpers.ts';

// Assignments and tiers: a tier reward raises owners in core, which keeps a higher tier; in a
// wallet whose tiers follow a measure, core moves them and sales sets none.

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
    const wallet = addWallet(org, { tiers: tiersOf('Silver', 'Gold') });
    const [silver, gold] = wallet.tiers;
    const [fresh, inSilver, inGold] = customersIn(org, 3).map(ownerOf);

    tierIn(org, inSilver ?? ownerOf({ id: '' }), wallet.id, silver?.key ?? '');
    tierIn(org, inGold ?? ownerOf({ id: '' }), wallet.id, gold?.key ?? '');

    const { id } = await client.loyaltyAssignments.create({
      title: 'Silver for all',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: [fresh?.ownerId ?? '', inSilver?.ownerId ?? '', inGold?.ownerId ?? ''],
      reward: 'tier',
      walletId: wallet.id,
      tier: silver?.key ?? null,
    });

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    const awards = await awardsOf(client, id);

    expect(awards.find((award) => award.ownerId === fresh?.ownerId)).toMatchObject({
      status: 'awarded',
      tier: silver?.key,
    });
    expect(reasonOf(awards, inSilver?.ownerId ?? '')).toBe('Already in Silver');
    expect(reasonOf(awards, inGold?.ownerId ?? '')).toBe('Keeps the higher tier Gold');
    expect(pointsIn(org, fresh ?? ownerOf({ id: '' }), wallet.id).tier).toBe(silver?.key);
    expect(pointsIn(org, inGold ?? ownerOf({ id: '' }), wallet.id).tier).toBe(gold?.key);

    // Core decides each raise under its lock, and logs a change with the assignment it was for.
    const raise = (owner: typeof fresh) => ({
      walletId: wallet.id,
      ...owner,
      tier: silver?.key,
      onlyUp: true,
      targetType: 'assignment',
      targetId: id,
    });

    expect(
      loyaltyCalls(org, 'setTier')
        .map((call) => call.input)
        .toSorted((a, b) => String(a.ownerId).localeCompare(String(b.ownerId))),
    ).toEqual(
      [fresh, inSilver, inGold]
        .map(raise)
        .toSorted((a, b) => String(a.ownerId).localeCompare(String(b.ownerId))),
    );
  });

  it('gives points into a wallet whose tiers follow a measure, and leaves its tiers to core', async () => {
    const org = 'org-ar10';
    const client = clientAs(org);

    const wallet = addWallet(org, {
      tiers: tiersOf('Member', 'Silver', 'Gold'),
      tierMeasure: 'earned',
    });

    const customers = customersIn(org, 2);
    const segment = segmentOf(org, customers);
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, wallet.id));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    for (const customer of customers) expect(pointsOf(org, customer, wallet.id)).toBe(500);

    expect(loyaltyCalls(org, 'setTier')).toEqual([]);
  });
});
