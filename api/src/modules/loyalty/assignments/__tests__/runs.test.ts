import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_ASSIGN_JOB, LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { addSegment } from '#/test/fake-core.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { campaign, couponOf } from '../../coupons/__tests__/helpers.ts';
import { balanceOf, walletIn } from '../../__tests__/helpers.ts';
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
    const wallet = await walletIn(client);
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
    expect(await balanceOf(client, first?.id ?? '', wallet.id)).toMatchObject({ balance: 500 });

    const account = await client.loyaltyAccounts.ofOwner({
      ownerType: 'customer',
      ownerId: first?.id ?? '',
    });

    const { items: entries } = await client.loyaltyAccounts.entries({
      accountId: account?.id ?? '',
    });

    expect(entries).toMatchObject([
      {
        points: 500,
        description: 'Thanks for joining',
        viaType: 'assignment',
        viaId: id,
        viaName: 'Welcome bonus',
      },
    ]);

    const added = (await eventsOf(org)).filter(
      (event) => event.type === LOYALTY_EVENTS.pointsAdded && event.subjectId === first?.id,
    );

    expect(added.map((event) => event.summary)).toEqual([
      `added 500 points to ${wallet.name} (0 → 500) from Welcome bonus`,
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
    const wallet = await walletIn(client);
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
    expect(await balanceOf(client, first?.id ?? '', wallet.id)).toMatchObject({ balance: 500 });
    expect(await balanceOf(client, newcomer?.id ?? '', wallet.id)).toMatchObject({ balance: 500 });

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

  it('skips frozen accounts and owners the wallet does not let earn, and retries them later', async () => {
    const org = 'org-ar5';
    const client = clientAs(org);
    const [earner, frozen, outsider] = customersIn(org, 3);

    addSegment(org, 'view-earners', [earner?.id ?? '', frozen?.id ?? '']);

    const wallet = await walletIn(client, { earnSegmentId: 'view-earners' });

    const account = await client.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: frozen?.id ?? '',
      walletId: wallet.id,
      points: 1,
      description: 'Start',
    });

    await client.loyaltyAccounts.freeze({ id: account.id, reason: 'Checking' });

    const { id } = await client.loyaltyAssignments.create({
      title: 'Hundred',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: [earner?.id ?? '', frozen?.id ?? '', outsider?.id ?? ''],
      reward: 'points',
      walletId: wallet.id,
      points: 100,
    });

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    const awards = await awardsOf(client, id);

    expect(reasonOf(awards, frozen?.id ?? '')).toBe(`Loyalty account ${account.number} is frozen`);
    expect(reasonOf(awards, outsider?.id ?? '')).toBe('Not in the wallet’s earning segment');
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 1, skipped: 2 });

    await client.loyaltyAccounts.unfreeze({ id: account.id });

    const again = await client.loyaltyAssignments.runNow({ id });

    await drain(app, org);

    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items[0]).toMatchObject({
      id: again.id,
      awarded: 1,
      skipped: 1,
    });
    expect(await balanceOf(client, frozen?.id ?? '', wallet.id)).toMatchObject({ balance: 101 });
    expect(
      await client.loyaltyAssignments.awards({ assignmentId: id, status: 'skipped' }),
    ).toMatchObject({ items: [{ ownerId: outsider?.id, runId: again.id }], totalCount: 1 });
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 2, skipped: 1 });
  });

  it('works through a large segment a page at a time, and a page delivered twice gives once', async () => {
    const org = 'org-ar6';
    const client = clientAs(org);
    const wallet = await walletIn(client);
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
    expect(await balanceOf(client, customers[0]?.id ?? '', wallet.id)).toMatchObject({
      balance: 10,
    });
    expect(await balanceOf(client, customers[149]?.id ?? '', wallet.id)).toMatchObject({
      balance: 10,
    });
  });

  it('stops a run when archived, keeping what it gave', async () => {
    const org = 'org-ar7';
    const client = clientAs(org);
    const wallet = await walletIn(client);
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
