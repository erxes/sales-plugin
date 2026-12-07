import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import {
  addWallet,
  editWallet,
  failLoyaltyCalls,
  givePoints,
  loseLoyaltyAnswer,
  loyaltyCalls,
} from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// Paying for a deal with points: core takes them before the save commits, so a refusal stops the
// save; a save that fails after taking them gives them back; one that never finishes leaves them
// to the hourly healing pass. A deal of 20_000 on a wallet of ₮1 (100) a point.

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

/** Past the 10-minute lease: the healing pass takes over a save that never finished. */
const afterLease = () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.now() + 11 * 60_000));
};

/** Core applies the next spend a save pays first, and its answer never reaches sales. */
const loseNextSpend = (org: string) =>
  loseLoyaltyAnswer(org, (call) => call.procedure === 'settle' && call.input.direction === 'spend');

/** A deal of 20_000 on a wallet of ₮1 a point, with no spend rules; the customer holds 50. */
const plainSetUp = async (org: string) => {
  const client = clientAs(org);
  const { wallet, campaign } = await campaignIn(client, org, 10);
  const deal = await dealIn(client, org, campaign);

  givePoints(org, ownerOf(deal.customer), wallet.id, 50);

  return { client, wallet, ...deal };
};

/** The database refuses a deal named "Refused at commit" at commit, after everything in it ran. */
const refuseAtCommit = (org: string) =>
  withOrg(org, (tx) =>
    tx.execute(sql`
      create or replace function test_refuse_at_commit() returns trigger language plpgsql as $$
      begin
        if new.name = 'Refused at commit' then raise exception 'refused at commit'; end if;
        return new;
      end $$;
      drop trigger if exists test_refuse_at_commit on sales_deals;
      create constraint trigger test_refuse_at_commit after update on sales_deals
        deferrable initially deferred for each row execute function test_refuse_at_commit();
    `),
  );

/** A deal paying with a wallet of 20% at most of a sale, in steps of 5 points; 50 points held. */
const setUp = async (org: string) => {
  const client = clientAs(org);

  const { wallet, campaign } = await campaignIn(
    client,
    org,
    10,
    {},
    {
      spendRules: { minBalance: null, maxShare: 20, step: 5 },
    },
  );

  const deal = await dealIn(client, org, campaign);

  givePoints(org, ownerOf(deal.customer), wallet.id, 50);

  return { client, wallet, ...deal };
};

describe('paying for a deal with points', () => {
  it('takes them before the save commits; a refusal keeps the deal and core as they were', async () => {
    const org = 'org-ds1';
    const { client, wallet, deal, customer, points } = await setUp(org);

    // 3_000 is 30 points, taken while the update runs, with the sale's total for the share rule.
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    expect(loyaltyCalls(org, 'settle').at(-1)?.input).toMatchObject({
      direction: 'spend',
      points: 30,
      totalAmount: 20_000,
      targetType: 'deal',
      targetId: deal.id,
    });

    const refusals = [
      // Over 20% of the sale.
      [{ [points]: 5_000, cash: 15_000 }, 'SPEND_RULE'],
      // Not whole steps of 5 points.
      [{ [points]: 3_200, cash: 16_800 }, 'SPEND_RULE'],
    ] as const;

    for (const [payments, code] of refusals) {
      await expect(client.deals.update({ id: deal.id, payments })).rejects.toMatchObject({ code });
    }

    expect((await client.deals.get({ id: deal.id })).payments).toMatchObject({ [points]: 3_000 });
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // Paying less gives the rest back once the save commits.
    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(40);
    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['refund_spend', 20],
    ]);
  });

  it('refuses more than the customer holds, and gives back what another wallet took', async () => {
    const org = 'org-ds2';
    const { client, wallet, deal, customer, points, pipeline } = await setUp(org);
    const bonus = addWallet(org, { name: 'Bonus' });

    const saved = await client.pipelines.get({ id: pipeline.id });

    await client.pipelines.update({
      id: pipeline.id,
      name: saved.name,
      stages: saved.stages.map(({ id, name, probability }) => ({ id, name, probability })),
      paymentTypes: [...saved.paymentTypes, { walletId: bonus.id, title: 'Bonus' }],
    });

    const bonusType = `loyalty_${bonus.id}`;

    // 10 from the first wallet fits; the 10 the bonus wallet would pay it doesn't hold.
    await expect(
      client.deals.update({
        id: deal.id,
        payments: { [points]: 1_000, [bonusType]: 1_000, cash: 18_000 },
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_POINTS' });

    expect((await client.deals.get({ id: deal.id })).payments).toEqual({});
    expect(pointsOf(org, customer, wallet.id)).toBe(50);
    expect(movesOf(org, customer)).toEqual([
      ['spend', -10],
      ['refund_spend', 10],
    ]);
  });

  it('gives the points back when the save fails after core took them', async () => {
    const org = 'org-ds3';
    const { client, wallet, deal, customer, points } = await setUp(org);

    await refuseAtCommit(org);

    await expect(
      client.deals.update({
        id: deal.id,
        name: 'Refused at commit',
        payments: { [points]: 3_000, cash: 17_000 },
      }),
    ).rejects.toThrow('Failed query: commit');

    expect((await client.deals.get({ id: deal.id })).name).toBe('Order');
    expect(pointsOf(org, customer, wallet.id)).toBe(50);
    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['refund_spend', 30],
    ]);
  });

  it('leaves a save that never finished to the healing pass, which gives the points back', async () => {
    const org = 'org-ds4';
    const { client, wallet, deal, customer, points } = await setUp(org);

    await refuseAtCommit(org);

    // Core goes away right after it took the points: the save can't give them back.
    failLoyaltyCalls(org, (call) => call.procedure === 'settle' && call.input.points === 0);

    await expect(
      client.deals.update({
        id: deal.id,
        name: 'Refused at commit',
        payments: { [points]: 3_000, cash: 17_000 },
      }),
    ).rejects.toThrow('Failed query: commit');

    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // The restate job leaves a payment a save is still taking alone.
    failLoyaltyCalls(org, null);
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // Within the hour, the healing pass sees the save never finished.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.now() + 11 * 60_000));

    expect(await deliverScheduled(app, org, 'loyalty.heal')).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(50);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toEqual([]);
  });

  it('pays again before a deal leaves a refund stage, and refuses the move without the points', async () => {
    const org = 'org-ds5';
    const { client, wallet, deal, customer, points, open, lost } = await setUp(org);

    await client.deals.update({ id: deal.id, payments: { [points]: 4_000, cash: 16_000 } });
    expect(pointsOf(org, customer, wallet.id)).toBe(10);

    await client.deals.move({ id: deal.id, stageId: lost });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(50);

    // Spent elsewhere meanwhile: the deal can't pay 40 again.
    givePoints(org, ownerOf(customer), wallet.id, -20);

    await expect(client.deals.move({ id: deal.id, stageId: open })).rejects.toMatchObject({
      code: 'INSUFFICIENT_POINTS',
    });
    expect((await client.deals.get({ id: deal.id })).stageId).toBe(lost);

    givePoints(org, ownerOf(customer), wallet.id, 20);
    await client.deals.move({ id: deal.id, stageId: open });
    expect(pointsOf(org, customer, wallet.id)).toBe(10);
  });

  it('offers the most a deal may pay: core’s quote with what it already pays', async () => {
    const org = 'org-ds6';
    const { client, wallet, deal, customer, points } = await setUp(org);

    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });

    const limit = await client.loyaltyPoints.spendLimit({
      ...ownerOf(customer),
      walletId: wallet.id,
      totalAmount: 20_000,
      target: { targetType: 'deal', targetId: deal.id },
    });

    // 40 points held and 10 on the deal; 20% of 20_000 caps it at 4_000.
    expect(limit).toEqual({
      walletName: wallet.name,
      balance: 50,
      pointValue: 100,
      step: 5,
      maxAmount: 4_000,
      blocked: null,
    });

    await expect(
      client.deals.update({ id: deal.id, customerId: null, payments: { [points]: 2_000 } }),
    ).rejects.toMatchObject({ message: 'Attach a customer to pay with points' });
  });

  it('gives back points core took for a save that failed, when core’s answer was lost', async () => {
    const org = 'org-ds-lost1';
    const { client, wallet, deal, customer, points } = await plainSetUp(org);

    loseNextSpend(org);

    await expect(
      client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

    // The deal did not save; core took 30 points for it.
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({});
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // The lease runs out; the healing pass takes over the save that never finished.
    afterLease();
    expect(await heal(org)).toBe(204);
    expect(await heal(org)).toBe(204);

    // Nothing pays with points, so the 30 are back.
    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['refund_spend', 30],
    ]);
    expect(pointsOf(org, customer, wallet.id)).toBe(50);
  });

  it('gives back what a raised payment took when the save failed and core’s answer was lost', async () => {
    const org = 'org-ds-lost2';
    const { client, wallet, deal, customer, points } = await plainSetUp(org);

    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(40);

    loseNextSpend(org);

    await expect(
      client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

    expect((await client.deals.get({ id: deal.id })).payments).toMatchObject({ [points]: 1_000 });
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    afterLease();
    expect(await heal(org)).toBe(204);

    // The deal pays 10 points: the 20 more core took are back.
    expect(pointsOf(org, customer, wallet.id)).toBe(40);
  });

  it('keeps a committed payment at the points it cost when the wallet’s point value changes', async () => {
    const org = 'org-ds-value';
    const { client, wallet, deal, customer, points } = await plainSetUp(org);

    // 3_000 paid with 30 points at ₮1 a point.
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);

    // A member makes each point pay ₮2 from now on.
    editWallet(org, wallet.id, { pointValue: 200 });

    // The deal is renamed: nothing about its payment changes.
    await client.deals.update({ id: deal.id, name: 'Order, renamed' });
    await settleJobs(org);

    // The sale was paid with 30 points; none come back.
    expect(movesOf(org, customer)).toEqual([['spend', -30]]);
    expect(pointsOf(org, customer, wallet.id)).toBe(20);
  });
});
