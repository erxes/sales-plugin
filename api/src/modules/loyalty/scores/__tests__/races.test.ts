import { setTimeout as delay } from 'node:timers/promises';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { gateLoyalty, givePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn, earnRow, tableOf } from './helpers.ts';

// A deal's restate job running while the deal changes again: the job and a save that pays with
// points take turns, so core never ends up holding an older state of the deal than it stands at.
// A deal of 20_000 on a wallet of ₮1 a point; its customer holds 50.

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

const settleJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.settle');

/** Core delivers the deal's restate job now, beside whatever else runs; its status. */
const settleNow = (orgId: string, dealId: string) =>
  deliverScheduled(app, orgId, 'loyalty.settle', { targetType: 'deal', targetId: dealId });

/** Lets `work` run until it is done or waits on something, then lets the held call go on. */
const whileHeld = async (release: () => void, work: Promise<unknown>) => {
  await Promise.race([work, delay(300)]);
  release();
};

describe('a deal changed while its points job runs', () => {
  it('never saves a points payment core no longer holds', async () => {
    const org = 'org-race-pay';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, customer, points } = await dealIn(client, org, campaign);

    givePoints(org, ownerOf(customer), wallet.id, 50);

    // The deal pays 3_000 with 30 points; a member lowers it to 1_000, and its job gives 20 back.
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    await settleJobs(org);
    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });

    // That job is at core's door when another member puts the 3_000 back.
    const gate = gateLoyalty(
      org,
      (call) => call.procedure === 'settle' && call.input.targetId === deal.id,
    );

    const lowering = settleNow(org, deal.id);

    await gate.arrived;

    const raising = client.deals.update({
      id: deal.id,
      payments: { [points]: 3_000, cash: 17_000 },
    });

    await whileHeld(gate.release, raising);
    expect(await lowering).toBe(204);
    await raising;

    // Another sale spends whatever the customer has left; the deal's jobs run.
    givePoints(org, ownerOf(customer), wallet.id, -pointsOf(org, customer, wallet.id));
    await settleJobs(org);

    // The deal stands paid with 3_000 of points, and core holds the 30 for it.
    const { standing } = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(standing).toMatchObject([{ direction: 'spend', points: 30, error: null }]);
  });

  it('never leaves an older state of the deal in core after a newer one', async () => {
    const org = 'org-race-stage';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org);
    const { deal, won, lost, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });

    // The won deal's job is at core's door, about to earn, when the deal moves to Lost.
    const gate = gateLoyalty(
      org,
      (call) => call.procedure === 'settle' && call.input.targetId === deal.id,
    );

    const earning = settleNow(org, deal.id);

    await gate.arrived;
    await client.deals.move({ id: deal.id, stageId: lost });

    const takingBack = settleNow(org, deal.id);

    await whileHeld(gate.release, takingBack);
    expect(await Promise.all([earning, takingBack])).toEqual([204, 204]);

    // What the won deal earned is back once the job of the lost one ran.
    expect(movesOf(org, customer)).toEqual([
      ['earn', 20],
      ['reverse', -20],
    ]);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);
  });

  it('gives the first-purchase bonus once when two first purchases are restated at once', async () => {
    const org = 'org-race-first';
    const client = clientAs(org);

    const { wallet, campaign } = await campaignIn(client, org, 10, {
      earnTable: tableOf([
        earnRow('base', 'percent', { all: 10 }),
        earnRow('bonus', 'fixed', { all: 100 }, { conditions: { firstPurchase: true } }),
      ]),
    });

    const { deal, won, customer, tea } = await dealIn(client, org, campaign);

    const second = await client.deals.create({
      stageId: won,
      name: 'Second order',
      customerId: customer.id,
      lines: [{ productId: tea.id, quantity: 2 }],
    });

    await client.deals.move({ id: deal.id, stageId: won });

    // The first deal's job is at core's door, earning the first purchase's bonus...
    const gate = gateLoyalty(
      org,
      (call) => call.procedure === 'settle' && call.input.targetId === deal.id,
    );

    const first = settleNow(org, deal.id);

    await gate.arrived;

    // ...when the second deal's job runs.
    const next = settleNow(org, second.id);

    await whileHeld(gate.release, next);
    expect(await Promise.all([first, next])).toEqual([204, 204]);

    // 20 points each, and the bonus of 100 once: only one is the customer's first purchase.
    expect(pointsOf(org, customer, wallet.id)).toBe(140);
  });
});
