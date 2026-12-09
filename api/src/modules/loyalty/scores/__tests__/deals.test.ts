import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { balanceIn, givePoints, loyalty, movesIn, setLoyaltyDown } from '#/test/fake-loyalty.ts';
import { putView } from '#/test/fake-views.ts';
import { deliverJobs, deliverQueued } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn, earnRow, tableOf } from './helpers.ts';

// A deal's points follow it into core: a job, queued with the change, works out what the deal
// earns and writes the difference once the change commits, and core retries it until it lands.
// A deal of 20_000 on a programme of ₮1 a point: 10% of what it paid with money earns.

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

/** Core's queue delivering the points jobs sales queued that never got through; their statuses. */
const pointsJobs = (orgId: string, attempt = 1) =>
  deliverQueued(app, orgId, 'loyalty.points', attempt);

describe('deal points in core', () => {
  it('earns once a move commits, earns an edit’s difference, and gives back in a refund stage', async () => {
    const org = 'org-sd1';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, open, won, lost, customer, tea } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });

    // The move queued the job; core holds nothing until it runs.
    expect(pointsOf(org, customer, program.id)).toBe(0);

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(20);

    expect(loyalty.entries(org).at(-1)).toMatchObject({
      kind: 'earn',
      programId: program.id,
      ...ownerOf(customer),
      amount: 20,
      source: 'sales',
      targetType: 'deal',
      targetId: deal.id,
    });

    // A third tea: core earns the difference only.
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(30);

    // Back to New: what it earned stands until a refund stage.
    await client.deals.move({ id: deal.id, stageId: open });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(30);

    await client.deals.move({ id: deal.id, stageId: lost });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(0);

    // Latest first, each earn taken back as it stood; the move to New wrote nothing.
    expect(movesOf(org, customer)).toEqual([
      ['earn', 20],
      ['earn', 10],
      ['reverse', -10],
      ['reverse', -20],
    ]);

    // Every job delivered again writes nothing twice.
    await deliverJobs(app, org, 'loyalty.points', 2);
    expect(movesOf(org, customer)).toHaveLength(4);
  });

  it('keeps the earning queued while core is away, and earns once its retry gets through', async () => {
    const org = 'org-sd2';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    setLoyaltyDown(org, true);
    await client.deals.move({ id: deal.id, stageId: won });

    // The move saved; its job failed, so core delivers it again.
    expect((await client.deals.get({ id: deal.id })).stageId).toBe(won);
    expect(await pointsJobs(org)).toEqual([500, 500]);
    expect(pointsOf(org, customer, program.id)).toBe(0);

    setLoyaltyDown(org, false);
    expect(await pointsJobs(org, 2)).toEqual([204, 204]);
    expect(pointsOf(org, customer, program.id)).toBe(20);
  });

  it('moves what a deal earned to its new customer, and gives everything back once removed', async () => {
    const org = 'org-sd3';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);
    const other = customerIn(org, 'Saraa');

    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(20);

    await client.deals.update({ id: deal.id, customerId: other.id });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(0);
    expect(pointsOf(org, other, program.id)).toBe(20);

    await client.deals.remove({ id: deal.id });
    await pointsJobs(org);
    expect(pointsOf(org, other, program.id)).toBe(0);
  });

  it('earns for a deal’s company when it has no customer', async () => {
    const org = 'org-sd4';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won } = await dealIn(client, org, campaign);
    const company = addCompany(org, 'Nomin LLC');

    await client.deals.update({ id: deal.id, customerId: null, companyId: company.id });
    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);

    const owner = { ownerType: 'company' as const, ownerId: company.id };

    expect(balanceIn(org, owner, program.id).balance).toBe(20);
    expect(movesIn(org, owner)).toEqual([['earn', 20]]);
  });

  it('moves what a company’s deal earned to the customer it gets, earning it once', async () => {
    const org = 'org-sd9';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);
    const company = addCompany(org, 'Nomin LLC');
    const owner = { ownerType: 'company' as const, ownerId: company.id };

    await client.deals.update({ id: deal.id, customerId: null, companyId: company.id });
    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);
    expect(balanceIn(org, owner, program.id).balance).toBe(20);

    // The deal names its customer now: its points are theirs, as a deal's customer's are.
    await client.deals.update({ id: deal.id, customerId: customer.id });
    await pointsJobs(org);

    expect(pointsOf(org, customer, program.id)).toBe(20);
    expect(movesIn(org, owner)).toEqual([
      ['earn', 20],
      ['reverse', -20],
    ]);
  });

  it('gives back what a customer a member took off paid and earned; the company pays and earns', async () => {
    const org = 'org-sd10';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer, points } = await dealIn(client, org, campaign);
    const company = addCompany(org, 'Nomin LLC');
    const owner = { ownerType: 'company' as const, ownerId: company.id };

    await givePoints(org, ownerOf(customer), program.id, 150);
    await givePoints(org, owner, program.id, 150);
    await client.deals.update({
      id: deal.id,
      companyId: company.id,
      payments: { [points]: 10_000, cash: 10_000 },
    });
    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);

    // 100 points paid ₮10_000; 10% of the ₮10_000 paid in cash earned 10.
    expect(pointsOf(org, customer, program.id)).toBe(60);

    // The sale wasn't the customer's: the company it names pays and earns.
    await client.deals.update({ id: deal.id, customerId: null });
    await pointsJobs(org);

    expect(pointsOf(org, customer, program.id)).toBe(150);
    expect(balanceIn(org, owner, program.id).balance).toBe(60);
    expect((await client.loyaltyPoints.ofDeal({ dealId: deal.id })).owner).toEqual(owner);
  });

  it('takes back what a won deal earned once a member takes its customer off', async () => {
    const org = 'org-sd11';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(20);

    await client.deals.update({ id: deal.id, customerId: null });
    await pointsJobs(org);

    expect(movesOf(org, customer)).toEqual([
      ['earn', 20],
      ['reverse', -20],
    ]);
  });

  it('keeps the customer on a deal paid with their points while no other contact pays', async () => {
    const org = 'org-sd12';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, customer, points } = await dealIn(client, org, campaign);

    await givePoints(org, ownerOf(customer), program.id, 150);
    await client.deals.update({ id: deal.id, payments: { [points]: 10_000, cash: 10_000 } });

    await expect(client.deals.update({ id: deal.id, customerId: null })).rejects.toThrow(
      'Attach a customer or company to pay with points',
    );

    // Once the deal pays no points, the customer comes off and their points go back.
    await client.deals.update({ id: deal.id, payments: { cash: 20_000 } });
    await client.deals.update({ id: deal.id, customerId: null });
    await pointsJobs(org);

    expect(pointsOf(org, customer, program.id)).toBe(150);
  });

  it('earns for a copy standing where deals earn, apart from the original', async () => {
    const org = 'org-sd5';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);

    const copy = await client.deals.copy({ id: deal.id });

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(40);
    expect(loyalty.entries(org).map((entry) => entry.targetId)).toEqual([deal.id, copy.id]);
  });

  it('earns only for a campaign’s segment', async () => {
    const org = 'org-sd6';
    const client = clientAs(org);
    putView(org, 'vip', []);

    const { program, campaign } = await campaignIn(client, org, 10, { earnSegmentId: 'vip' });
    const { deal, won, customer } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(0);

    const loyaltyTab = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(loyaltyTab.earns[0]?.skips).toEqual([{ reason: 'not-eligible' }]);
  });

  it('keeps a first purchase’s bonus once a later deal of the customer earns', async () => {
    const org = 'org-sd7';
    const client = clientAs(org);

    const { program, campaign } = await campaignIn(client, org, 10, {
      earnTable: tableOf([
        earnRow('base', 'percent', { all: 10 }),
        earnRow('bonus', 'fixed', { all: 100 }, { conditions: { firstPurchase: true } }),
      ]),
    });

    const { deal, won, customer, tea } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(120);

    const second = await client.deals.create({
      stageId: won,
      name: 'Again',
      customerId: customer.id,
      lines: [{ productId: tea.id, quantity: 1 }],
    });

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(130);

    // The first deal edited: still its owner's first purchase.
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(140);

    expect(loyalty.entries(org).filter((entry) => entry.targetId === second.id)).toHaveLength(1);
  });

  it('earns a purchase at the tier it was made in, though core raised the tier since', async () => {
    const org = 'org-sd8';
    const client = clientAs(org);

    const { program, campaign } = await campaignIn(
      client,
      org,
      10,
      {
        earnTable: tableOf([earnRow('base', 'percent', { silver: 10, gold: 20 })]),
      },
      {
        tiers: [
          { key: 'silver', name: 'Silver', minPoints: 0 },
          { key: 'gold', name: 'Gold', minPoints: 25 },
        ],
      },
    );

    const { deal, won, customer, tea } = await dealIn(client, org, campaign);

    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await client.deals.move({ id: deal.id, stageId: won });
    await pointsJobs(org);

    // 10% of 30_000 at Silver; the 30 points it earned reach Gold.
    expect(pointsOf(org, customer, program.id)).toBe(30);
    expect(balanceIn(org, ownerOf(customer), program.id).tier).toBe('gold');

    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    await pointsJobs(org);

    // Still Silver's 10%, of 40_000: not Gold's.
    expect(pointsOf(org, customer, program.id)).toBe(40);
  });
});
