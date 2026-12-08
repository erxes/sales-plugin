import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProgram, balanceIn, setTierByHand, tiersOf } from '#/test/fake-loyalty.ts';
import { ownerOf } from '../../__tests__/helpers.ts';
import { customersIn, drain, pointsTo, segmentOf } from './helpers.ts';

// Assignments and tiers: a tier reward raises owners in a programme without thresholds, keeping a
// higher tier; a programme whose tiers follow the points earned takes points, and its tiers are
// core's to set.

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
    const program = await addProgram(org, { tiers: tiersOf('Silver', 'Gold') });
    const [silver, gold] = program.tiers;
    const [fresh, inSilver, inGold] = customersIn(org, 3).map(ownerOf);

    await setTierByHand(org, inSilver ?? ownerOf({ id: '' }), program.id, silver?.key ?? '');
    await setTierByHand(org, inGold ?? ownerOf({ id: '' }), program.id, gold?.key ?? '');

    const { id } = await client.loyaltyAssignments.create({
      title: 'Silver for all',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: [fresh?.ownerId ?? '', inSilver?.ownerId ?? '', inGold?.ownerId ?? ''],
      reward: 'tier',
      programId: program.id,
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
    expect(balanceIn(org, fresh ?? ownerOf({ id: '' }), program.id).tier).toBe(silver?.key);
    expect(balanceIn(org, inGold ?? ownerOf({ id: '' }), program.id).tier).toBe(gold?.key);
  });

  it('gives points into a programme whose tiers follow points earned, and no tier', async () => {
    const org = 'org-ar10';
    const client = clientAs(org);

    const program = await addProgram(org, {
      tiers: [
        { key: 'member', name: 'Member', minPoints: 0 },
        { key: 'gold', name: 'Gold', minPoints: 400 },
      ],
    });

    const customers = customersIn(org, 2);
    const segment = segmentOf(org, customers);
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, program.id));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    // Core raised them by its thresholds.
    for (const customer of customers) {
      expect(balanceIn(org, ownerOf(customer), program.id)).toEqual({ balance: 500, tier: 'gold' });
    }

    await expect(
      client.loyaltyAssignments.create({
        title: 'Gold for all',
        ownerType: 'customer',
        audience: 'segment',
        segmentId: segment.id,
        reward: 'tier',
        programId: program.id,
        tier: 'gold',
      }),
    ).rejects.toThrow('tiers follow the points owners earn');
  });
});
