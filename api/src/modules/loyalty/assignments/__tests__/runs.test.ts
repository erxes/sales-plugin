import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_ASSIGN_JOB } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import {
  accountStatus,
  addWallet,
  editWallet,
  entriesOf,
  givePoints,
  failLoyaltyCalls,
  gateLoyalty,
  loyaltyCalls,
} from '#/test/fake-loyalty-reads.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { campaign, couponOf } from '../../coupons/__tests__/helpers.ts';
import { ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { customersIn, drain, pointsTo, segmentOf } from './helpers.ts';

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

describe('loyalty assignment runs', () => {
  it('gives each member of the segment the points once, in the assignment’s name', async () => {
    const org = 'org-ar1';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const customers = customersIn(org, 3);
    const segment = segmentOf(org, customers);
    const [first] = customers;

    const { id } = await client.loyaltyAssignments.create(
      pointsTo(segment.id, wallet.id, { description: 'Thanks for joining' }),
    );

    expect(await client.loyaltyAssignments.activate({ id })).toMatchObject({ status: 'active' });
    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'running', awarded: 0, startedBy: `user-${org}` },
    ]);
    expect(new Set(await drain(app, org))).toEqual(new Set([204]));
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'done',
      awarded: 3,
      skipped: 0,
      failed: 0,
    });
    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'done', awarded: 3, skipped: 0, failed: 0, cursor: null, error: null },
    ]);
    expect(pointsOf(org, first ?? { id: '' }, wallet.id)).toBe(500);

    // Core keeps the points under the assignment, keyed by it and the owner.
    const entries = entriesOf(org, ownerOf(first ?? { id: '' }));

    expect(entries).toMatchObject([
      {
        kind: 'earn',
        availableDelta: 50_000,
        dedupeKey: `assignment:${id}:customer:${first?.id ?? ''}`,
        targetType: 'assignment',
        targetId: id,
        reason: 'Thanks for joining',
      },
    ]);
    expect(
      await client.loyaltyAssignments.ownerAwards({
        ownerType: 'customer',
        ownerId: first?.id ?? '',
      }),
    ).toMatchObject([
      {
        assignmentId: id,
        title: 'Welcome bonus',
        reward: 'points',
        points: 500,
        status: 'awarded',
        entryId: entries[0]?.id,
      },
    ]);
  });

  it('runs again for newcomers only: owners awarded before are left alone', async () => {
    const org = 'org-ar2';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const [first, newcomer] = customersIn(org, 2);
    const segment = segmentOf(org, first ? [first] : []);
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, wallet.id));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);
    segment.ids.push(newcomer?.id ?? '');

    await expect(client.loyaltyAssignments.activate({ id })).rejects.toThrow(
      'It has run: Run now runs it again',
    );

    const again = await client.loyaltyAssignments.runNow({ id });

    await drain(app, org);

    const runs = await client.loyaltyAssignments.runs({ assignmentId: id });

    expect(runs.items).toMatchObject([
      { id: again.id, status: 'done', awarded: 1, skipped: 0 },
      { status: 'done', awarded: 1 },
    ]);
    expect(pointsOf(org, first ?? { id: '' }, wallet.id)).toBe(500);
    expect(pointsOf(org, newcomer ?? { id: '' }, wallet.id)).toBe(500);

    // Once the reward has reached owners, it stays.
    await expect(
      client.loyaltyAssignments.update({ ...pointsTo(segment.id, wallet.id, { points: 9 }), id }),
    ).rejects.toThrow('It has reached owners already');
    expect(
      await client.loyaltyAssignments.update({
        ...pointsTo(segment.id, wallet.id, { title: 'Hello' }),
        id,
      }),
    ).toMatchObject({ title: 'Hello', points: 500 });
  });

  it('gives each their own code, which only they own', async () => {
    const org = 'org-ar3';
    const client = clientAs(org);
    const customers = customersIn(org, 2);
    const gift = await client.couponCampaigns.create(campaign({ title: 'Gift' }));

    const { id } = await client.loyaltyAssignments.create({
      title: 'Gift codes',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: customers.map((customer) => customer.id),
      reward: 'coupon',
      couponCampaignId: gift.id,
    });

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    const awards = await awardsOf(client, id);
    const codes = awards.map((award) => award.couponCode ?? '');

    expect(awards.map((award) => award.status)).toEqual(['awarded', 'awarded']);
    expect(new Set(codes).size).toBe(2);

    const owners = await Promise.all(codes.map((code) => couponOf(client, code)));

    expect(new Set(owners.map((coupon) => coupon?.ownerId))).toEqual(
      new Set(customers.map((customer) => customer.id)),
    );
    expect(owners.every((coupon) => coupon?.ownerType === 'customer')).toBe(true);
  });

  it('skips an owner core refuses, a frozen account, and retries them later', async () => {
    const org = 'org-ar5';
    const client = clientAs(org);
    const [earner, frozen] = customersIn(org, 2);
    // A frozen account earns nothing in a wallet that blocks everything.
    const wallet = addWallet(org, { frozenBlocks: 'all' });
    const held = ownerOf(frozen ?? { id: '' });

    givePoints(org, held, wallet.id, 1);
    accountStatus(org, held, 'frozen');

    const { id } = await client.loyaltyAssignments.create({
      title: 'Hundred',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: [earner?.id ?? '', frozen?.id ?? ''],
      reward: 'points',
      walletId: wallet.id,
      points: 100,
    });

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    const awards = await awardsOf(client, id);

    expect(reasonOf(awards, frozen?.id ?? '')).toMatch(/^Loyalty account \d{10} is frozen$/);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 1, skipped: 1 });

    accountStatus(org, held, 'active');

    const again = await client.loyaltyAssignments.runNow({ id });

    await drain(app, org);

    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items[0]).toMatchObject({
      id: again.id,
      awarded: 1,
      skipped: 0,
    });
    expect(pointsOf(org, frozen ?? { id: '' }, wallet.id)).toBe(101);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 2, skipped: 0 });
  });

  it('waits for core when it is out of reach, then gives each owner once', async () => {
    const org = 'org-ar9';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const customers = customersIn(org, 3);
    const segment = segmentOf(org, customers);
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, wallet.id));

    await client.loyaltyAssignments.activate({ id });

    // Core gives the first owner their points, then stops answering: the batch fails and
    // records nothing, and core delivers it again.
    let answered = 0;

    failLoyaltyCalls(org, (call) => {
      if (call.procedure !== 'earn') return false;

      answered += 1;

      return answered > 1;
    });
    expect(await deliverJobs(app, org, LOYALTY_ASSIGN_JOB)).toEqual([500]);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 0 });

    failLoyaltyCalls(org, null);
    await drain(app, org);

    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'done',
      awarded: 3,
    });

    // The first owner was asked for twice, under one key: they got the points once.
    for (const customer of customers) {
      expect(pointsOf(org, customer, wallet.id)).toBe(500);
      expect(entriesOf(org, ownerOf(customer))).toHaveLength(1);
    }
  });

  it('skips owners core refuses when their page comes again after the wallet left sales', async () => {
    const org = 'org-ar13';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const customers = customersIn(org, 2);
    const segment = segmentOf(org, customers);
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, wallet.id));

    await client.loyaltyAssignments.activate({ id });

    // Core gives the first owner asked their points, then stops answering: the page comes again.
    failLoyaltyCalls(
      org,
      (call) => call.procedure === 'earn' && loyaltyCalls(org, 'earn').length > 1,
    );
    expect(await deliverJobs(app, org, LOYALTY_ASSIGN_JOB)).toEqual([500]);
    failLoyaltyCalls(org, null);

    const given = customers.find(
      ({ id: ownerId }) => ownerId === loyaltyCalls(org, 'earn')[0]?.input.ownerId,
    );

    // A member takes sales off the wallet while the page asks core again for that owner.
    const gate = gateLoyalty(org, (call) => call.procedure === 'earn');
    const draining = drain(app, org);

    await gate.arrived;
    editWallet(org, wallet.id, { plugins: [] });
    gate.release();
    await draining;

    // Core answers a repeat only while the wallet lists sales; what it gave stands, once.
    const notListed = `${wallet.name} does not list sales`;

    expect((await awardsOf(client, id)).map((award) => award.reason)).toEqual([
      notListed,
      notListed,
    ]);
    expect(entriesOf(org, ownerOf(given ?? { id: '' }))).toHaveLength(1);
    expect(
      customers.map((customer) => pointsOf(org, customer, wallet.id)).toSorted((a, b) => a - b),
    ).toEqual([0, 500]);
  });

  it('works through a large segment a page at a time, and a page delivered twice gives once', async () => {
    const org = 'org-ar6';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const customers = customersIn(org, 150);
    const segment = segmentOf(org, customers);

    const { id } = await client.loyaltyAssignments.create(
      pointsTo(segment.id, wallet.id, { points: 10 }),
    );

    await client.loyaltyAssignments.activate({ id });
    // One delivery: the first page, and the next one queued.
    await deliverJobs(app, org, LOYALTY_ASSIGN_JOB);
    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'running', awarded: 100 },
    ]);

    // Paused, the run waits at its page.
    await client.loyaltyAssignments.pause({ id });
    await drain(app, org);
    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'running', awarded: 100 },
    ]);

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'done', awarded: 150 },
    ]);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'done',
      awarded: 150,
    });
    expect(pointsOf(org, customers[0] ?? { id: '' }, wallet.id)).toBe(10);
    expect(pointsOf(org, customers[149] ?? { id: '' }, wallet.id)).toBe(10);
    // A page delivered again asked core again under the same keys: nobody got more.
    expect(new Set(loyaltyCalls(org, 'earn').map((call) => call.input.dedupeKey)).size).toBe(150);
  });

  it('stops a run when archived, keeping what it gave', async () => {
    const org = 'org-ar7';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const segment = segmentOf(org, customersIn(org, 120));
    const { id } = await client.loyaltyAssignments.create(pointsTo(segment.id, wallet.id));

    await client.loyaltyAssignments.activate({ id });
    await deliverJobs(app, org, LOYALTY_ASSIGN_JOB);
    await client.loyaltyAssignments.archive({ id });
    await drain(app, org);

    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'failed', awarded: 100, error: 'Archived before it finished' },
    ]);
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'archived',
      awarded: 100,
    });
  });
});
