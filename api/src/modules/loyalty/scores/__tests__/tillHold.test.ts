import { setTimeout as delay } from 'node:timers/promises';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { loyaltySettlements } from '#/db/schema/loyalty.ts';
import { startApp } from '#/test/app.ts';
import { eventsOf } from '#/test/client.ts';
import { addWallet, gateLoyalty } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { movesOf, pointsOf } from '../../__tests__/helpers.ts';
import { tillWith } from './till.ts';

// The points a till takes while the cashier takes the payment stay taken until the till pushes
// the sale or gives them back: a till works offline for everything but points, so a sale may reach
// sales days later. Only a week after does the healing pass give them back, and say so.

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

const settleJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.settle');

const heal = (orgId: string) => deliverScheduled(app, orgId, 'loyalty.heal');

/** The clock moves `minutes` on. */
const later = (minutes: number) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.now() + minutes * 60_000));
};

const WEEK = 7 * 24 * 60;

/** What sales holds for each key: the order, its points and why core refused them. */
const standing = (orgId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .select({
        targetId: loyaltySettlements.targetId,
        points: loyaltySettlements.points,
        error: loyaltySettlements.error,
        leased: loyaltySettlements.wantedAt,
      })
      .from(loyaltySettlements),
  );

describe('points a till took for a sale it hasn’t pushed', () => {
  it('keeps the points a till took for a sale it pushes after the healing pass ran', async () => {
    const org = 'org-th-late';
    const wallet = addWallet(org);
    const { order, push, take } = await tillWith(app, org, wallet);

    // The cashier takes 40 of the customer's 50 points for sale a and hands the goods over;
    // then the till loses its internet before it pushes the sale.
    expect(await take('a', 4_000)).toEqual({ status: 200, json: { points: 40 } });

    // The hourly pass runs once the 10-minute lease of a save is past: sale a isn't in sales yet.
    later(11);
    expect(await heal(org)).toBe(204);

    // The customer pays another sale with the same points (another till, or another cashier).
    const second = await take('b', 4_000);

    // The first till is back online and pushes sale a, paid with 40 points at the till.
    const [saved] = await push(order('a', 4_000));

    expect(saved?.error).toBeUndefined();
    await settleJobs(org);

    // Core holds the 40 points for sale a, so sale b could not take them.
    expect((await standing(org)).find((row) => row.targetId === saved?.id)).toMatchObject({
      points: 40,
      error: null,
    });
    expect(second.status).not.toBe(200);
  });

  it('gives back points a cashier clears at once, and those of a sale never pushed after a week', async () => {
    const org = 'org-th-week';
    const wallet = addWallet(org);
    const { customer, posId, order, push, take } = await tillWith(app, org, wallet, ['admin-1']);

    await take('a', 3_000);
    await take('a', 0);
    expect(pointsOf(org, customer, wallet.id)).toBe(50);

    // The till took 20 points for sale b and never pushed it: they stay taken for a week.
    await take('b', 2_000);
    later(WEEK - 60);
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(30);

    later(61);
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(50);

    // The customer's timeline says so, and the POS's admins hear of it.
    const [returned] = (await eventsOf(org)).filter(
      (event) => event.type === 'sales.loyalty.till_points_returned',
    );

    expect(returned).toMatchObject({
      subjectId: customer.id,
      payload: { posId, clientId: 'b', walletId: wallet.id, points: 20, amount: 2_000 },
      notify: { userIds: ['admin-1'], title: 'Points of a till sale went back' },
    });

    // The sale arrives at last: it takes its 20 points again, once.
    const [saved] = await push(order('b', 2_000));

    await settleJobs(org);
    expect(saved?.id).toBe(returned?.entityId);
    expect(pointsOf(org, customer, wallet.id)).toBe(30);
    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['refund_spend', 30],
      ['spend', -20],
      ['refund_spend', 20],
      ['spend', -20],
    ]);
  });

  it('keeps a payment the till takes while the healing pass gives back the one before', async () => {
    const org = 'org-th-race';
    const wallet = addWallet(org);
    const { customer, take } = await tillWith(app, org, wallet);

    await take('a', 2_000);
    later(WEEK + 1);

    // The pass is at core's door, giving back the week-old 20 points of sale a...
    const gate = gateLoyalty(org, (call) => call.procedure === 'settle' && call.input.points === 0);

    const healing = heal(org);

    await gate.arrived;

    // ...when the cashier, back online, takes 3_000 of the sale with points.
    const taking = take('a', 3_000);

    await Promise.race([taking, delay(300)]);
    gate.release();

    expect(await healing).toBe(204);
    expect(await taking).toEqual({ status: 200, json: { points: 30 } });

    // Core holds the 30 points the till was told it took, and they stay the till's.
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
    later(60);
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
    expect(
      (await standing(org)).map(({ points, error, leased }) => ({
        points,
        error,
        leased: !!leased,
      })),
    ).toEqual([{ points: 30, error: null, leased: true }]);
  });
});
