import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addWallet, editWallet, givePoints } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';
import { tillWith } from './till.ts';

// The price of a points payment that changes: what it still pays keeps the price it was paid at,
// and only a raise pays at a point's value now. Wallets of ₮1 a point until a member makes a
// point pay ₮2.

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

/** A deal of 20_000 paying 3_000 with 30 of the customer's 50 points, at ₮1 a point. */
const paidDeal = async (org: string, paid: number) => {
  const client = clientAs(org);
  const { wallet, campaign } = await campaignIn(client, org, 10);
  const { deal, customer, points } = await dealIn(client, org, campaign);

  givePoints(org, ownerOf(customer), wallet.id, 50);

  const pay = (amount: number, name?: string) =>
    client.deals.update({
      id: deal.id,
      ...(name && { name }),
      payments: { [points]: amount, cash: 20_000 - amount },
    });

  await pay(paid);
  await settleJobs(org);

  // A point pays ₮2 from now on.
  editWallet(org, wallet.id, { pointValue: 200 });

  return { client, wallet, deal, customer, pay };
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

describe('a points payment that changes', () => {
  it('gives back what a lowered payment no longer pays, at the price it was paid', async () => {
    const org = 'org-pp-lowered';
    const { customer, pay } = await paidDeal(org, 3_000);

    // A third of the payment comes off: a third of the 30 points it cost come back.
    await pay(2_000);
    await settleJobs(org);

    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['refund_spend', 10],
    ]);
  });

  it('pays a raise at a point’s value now, keeping what was paid at its price', async () => {
    const org = 'org-pp-raised';
    const { wallet, customer, pay } = await paidDeal(org, 3_000);

    // 1_000 more costs 5 points at ₮2; the 3_000 paid before stays at its 30.
    await pay(4_000);
    await settleJobs(org);

    expect(movesOf(org, customer)).toEqual([
      ['spend', -30],
      ['spend', -5],
    ]);
    expect(pointsOf(org, customer, wallet.id)).toBe(15);
  });

  it('puts back the points a failed raise took, as the payment was paid', async () => {
    const org = 'org-pp-restored';
    const { client, deal, wallet, customer, pay } = await paidDeal(org, 1_000);

    await refuseAtCommit(org);

    // The raise to 3_000 takes 10 more points at ₮2, then the save fails at commit.
    await expect(pay(3_000, 'Refused at commit')).rejects.toThrow('Failed query: commit');

    // The 1_000 the deal still pays stands at the 10 points it cost.
    expect(pointsOf(org, customer, wallet.id)).toBe(40);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).standing).toMatchObject([
      { direction: 'spend', points: 10, amount: 1_000, error: null },
    ]);
  });

  it('prices a till’s next payment alone, keeping what the till took at its price', async () => {
    const org = 'org-pp-till';
    const wallet = addWallet(org);
    const { customer, take } = await tillWith(app, org, wallet);

    expect(await take('a', 2_000)).toEqual({ status: 200, json: { points: 20 } });

    // A point pays ₮2 from now on; the cashier adds 1_000 more, paid with 5 points.
    editWallet(org, wallet.id, { pointValue: 200 });
    expect(await take('a', 3_000)).toEqual({ status: 200, json: { points: 25 } });
    expect(pointsOf(org, customer, wallet.id)).toBe(25);
  });
});
