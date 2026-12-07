import { setTimeout as delay } from 'node:timers/promises';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { pool } from '#/db/client.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { gateLoyalty, givePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverScheduled } from '#/test/jobs.ts';
import { customerIn, ownerOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// Points jobs and saves paying with points at once, more of them than the pool's 10 connections:
// each holds one connection while it holds its deal's lock, and never waits for a second.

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

/** `count` won deals of one customer, earning the campaign. */
const wonDeals = async (org: string, count: number, percent = 10) => {
  const client = clientAs(org);
  const { wallet, campaign } = await campaignIn(client, org, percent);
  const { won, tea, points } = await dealIn(client, org, campaign);
  const customer = customerIn(org);
  const ids: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const deal = await client.deals.create({
      stageId: won,
      name: `Order ${index}`,
      customerId: customer.id,
      lines: [{ productId: tea.id, quantity: 1 }],
    });

    ids.push(deal.id);
  }

  return { client, wallet, customer, points, ids };
};

/** Core delivering each deal's points job at once, as several of its processes do. */
const settleAtOnce = (org: string, ids: string[]) =>
  Promise.all(
    ids.map((id) =>
      deliverScheduled(app, org, 'loyalty.settle', { targetType: 'deal', targetId: id }),
    ),
  );

/** `work`'s outcome, or `hung` when it takes more than 10 s; and what the pool holds after. */
const within10s = async (work: Promise<unknown>) => {
  const outcome = await Promise.race([work, delay(10_000).then(() => 'hung' as const)]);

  return { outcome, waiting: pool.waitingCount };
};

describe('points jobs and saves at once', () => {
  it('restates twelve won deals whose jobs core delivers at once', async () => {
    const org = 'org-pool-jobs';
    const { ids } = await wonDeals(org, 12);

    expect(await within10s(settleAtOnce(org, ids))).toEqual({
      outcome: ids.map(() => 204),
      waiting: 0,
    });
  }, 60_000);

  it('restates five won deals while members save them paying with points', async () => {
    const org = 'org-pool-saves';
    const { client, wallet, customer, points, ids } = await wonDeals(org, 5);

    givePoints(org, ownerOf(customer), wallet.id, 500);

    // Each deal's job is at core's door, earning, holding the deal's lock.
    const gates = ids.map((id) =>
      gateLoyalty(org, (call) => call.procedure === 'settle' && call.input.targetId === id),
    );

    const settled = settleAtOnce(org, ids);

    await Promise.all(gates.map((gate) => gate.arrived));

    // Meanwhile members save the five deals, each paying 1_000 with points: each save waits for
    // its deal's lock on a connection of its own.
    const saved = Promise.all(
      ids.map((id) => client.deals.update({ id, payments: { [points]: 1_000, cash: 9_000 } })),
    );

    await delay(1_000);

    for (const gate of gates) gate.release();

    expect(await within10s(Promise.all([settled, saved]).then(() => 'done'))).toEqual({
      outcome: 'done',
      waiting: 0,
    });

    // Each deal stands paid with its 10 points.
    const standing = await Promise.all(
      ids.map(async (dealId) => (await client.loyaltyPoints.ofDeal({ dealId })).standing),
    );

    expect(
      standing.map((rows) =>
        rows.filter((row) => row.direction === 'spend').map((row) => row.points),
      ),
    ).toEqual(ids.map(() => [10]));
  }, 60_000);

  it('fails a request that waits 10 s for a connection, and goes on once one is free', async () => {
    const client = clientAs('org-pool-full');
    const held = await Promise.all(Array.from({ length: 10 }, () => pool.connect()));

    try {
      const waited = Promise.race([
        client.boards.list({}).then(() => 'answered' as const),
        delay(20_000).then(() => 'hung' as const),
      ]);

      await expect(waited).rejects.toThrow('timeout exceeded when trying to connect');
    } finally {
      for (const connection of held) connection.release();
    }

    expect(await client.boards.list({})).toEqual([]);
  }, 30_000);
});
