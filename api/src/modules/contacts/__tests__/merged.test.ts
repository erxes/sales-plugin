import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct, addSegment, mergeContacts } from '#/test/fake-core.ts';
import { addProgram, givePoints } from '#/test/fake-loyalty.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../loyalty/__tests__/helpers.ts';
import { drain } from '../../loyalty/assignments/__tests__/helpers.ts';
import { campaignIn, dealIn } from '../../loyalty/scores/__tests__/helpers.ts';

// Core merged a customer into another, and moved their points to the kept one: what sales picked
// the merged-away customer for (a deal, an assignment's audience, a pricing plan's broker) holds
// for the kept one, and so does what a deal stands at in core. A till that still names them reads
// the kept one.

// Core signs its jobs and events; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
    verifyCoreEvent: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return sdk.DeliveredEvent.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

/** Core tells sales it merged `from` into `into`. */
const tellMerged = async (orgId: string, into: { id: string }, from: { id: string }) => {
  const merged = await deliverEvent(
    app,
    orgId,
    'core.customer.merged',
    { subjectId: into.id },
    { mergedIds: [from.id] },
  );

  expect(merged.status).toBe(204);
};

/** Core merges `from` into `into`, and tells sales. */
const merge = async (orgId: string, into: { id: string }, from: { id: string }) => {
  mergeContacts(orgId, 'customer', into.id, [from.id]);
  await tellMerged(orgId, into, from);
};

describe('what names a customer core merged away', () => {
  it('gives an assignment picked for them to the kept customer', async () => {
    const org = 'org-mg-assign';
    const client = clientAs(org);
    const program = await addProgram(org);
    const picked = customerIn(org, 'Picked');
    const kept = customerIn(org, 'Kept');

    const { id } = await client.loyaltyAssignments.create({
      title: 'Welcome bonus',
      ownerType: 'customer',
      audience: 'owners',
      ownerIds: [picked.id],
      reward: 'points',
      programId: program.id,
      points: 500,
    });

    await merge(org, kept, picked);

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    expect(pointsOf(org, kept, program.id)).toBe(500);
  });

  it('takes back from the kept customer what the merged-away one’s deal earned, once it is lost', async () => {
    const org = 'org-mg-deal';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, lost, customer } = await dealIn(client, org, campaign);
    const kept = customerIn(org, 'Kept');

    await client.deals.move({ id: deal.id, stageId: won });
    await deliverQueued(app, org, 'loyalty.points');
    expect(pointsOf(org, customer, program.id)).toBe(20);

    await merge(org, kept, customer);
    expect(pointsOf(org, kept, program.id)).toBe(20);
    expect((await client.deals.get({ id: deal.id })).customerId).toBe(kept.id);

    await client.deals.move({ id: deal.id, stageId: lost });
    await deliverQueued(app, org, 'loyalty.points');
    expect(pointsOf(org, kept, program.id)).toBe(0);
  });

  it('leaves what a deal stands at in core alone when it is restated before sales hears of a merge', async () => {
    const org = 'org-mg-gap';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer, points } = await dealIn(client, org, campaign);
    const kept = customerIn(org, 'Kept');

    await givePoints(org, ownerOf(customer), program.id, 150);
    await client.deals.update({ id: deal.id, payments: { [points]: 10_000, cash: 10_000 } });
    await client.deals.move({ id: deal.id, stageId: won });
    await deliverQueued(app, org, 'loyalty.points');

    // 100 points paid ₮10_000; 10% of the ₮10_000 paid in cash earned 10.
    expect(pointsOf(org, customer, program.id)).toBe(60);

    // Core merges the customer away and moves their entries; sales hears of it later.
    mergeContacts(org, 'customer', kept.id, [customer.id]);
    expect(pointsOf(org, kept, program.id)).toBe(60);

    // Meanwhile a member saves the deal, which still names the merged-away customer.
    await client.deals.update({ id: deal.id, name: 'Renamed' });
    await deliverQueued(app, org, 'loyalty.points');

    await tellMerged(org, kept, customer);
    await deliverQueued(app, org, 'loyalty.points');

    expect(pointsOf(org, kept, program.id)).toBe(60);
    expect(movesOf(org, kept)).toEqual([
      ['adjust', 150],
      ['spend', -100],
      ['earn', 10],
      ['merge', 0],
    ]);

    const loyalty = await client.loyaltyPoints.ofDeal({ dealId: deal.id });

    expect(loyalty.owner).toEqual(ownerOf(kept));
    expect(
      loyalty.standing
        .toSorted((a, b) => a.kind.localeCompare(b.kind))
        .map((row) => [row.kind, row.ownerId, row.points]),
    ).toEqual([
      ['earn', kept.id, 10],
      ['spend', kept.id, 100],
    ]);
  });

  it('earns for the kept customer what a deal won before sales heard of the merge earns', async () => {
    const org = 'org-mg-gap-won';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);
    const kept = customerIn(org, 'Kept');

    mergeContacts(org, 'customer', kept.id, [customer.id]);

    // Won while it still names the merged-away customer: core refuses to earn for them.
    await client.deals.move({ id: deal.id, stageId: won });
    await deliverQueued(app, org, 'loyalty.points');
    expect(pointsOf(org, kept, program.id)).toBe(0);

    await tellMerged(org, kept, customer);
    await deliverQueued(app, org, 'loyalty.points');

    expect(pointsOf(org, kept, program.id)).toBe(20);
    expect(movesOf(org, kept)).toEqual([['earn', 20]]);
  });

  it('tells a till that still names the merged-away buyer the kept customer’s points', async () => {
    const org = 'org-mg-till';
    const client = clientAs(org);
    const customer = customerIn(org);
    const kept = customerIn(org, 'Kept');

    // The till's campaign earns only for its segment, which holds the kept customer.
    addSegment(org, 'vip', [kept.id]);

    const { program, campaign } = await campaignIn(client, org, 10, { earnSegmentId: 'vip' });
    const { token } = await client.pos.create({ name: 'Till', earnCampaignId: campaign.id });
    const tea = await addProduct(org, { name: 'Tea', price: 5_000 });

    await givePoints(org, ownerOf(customer), program.id, 50);
    await merge(org, kept, customer);

    expect(await app.callPos(token, '/loyalty/owner', ownerOf(customer))).toMatchObject({
      status: 200,
      json: { balances: [{ programId: program.id, balance: 50 }] },
    });

    const lines = [{ productId: tea.id, quantity: 2, unitPrice: 5_000, discount: 0 }];
    const sale = { ...ownerOf(customer), lines, totalAmount: 10_000 };

    expect(await app.callPos(token, '/loyalty/earn-preview', sale)).toMatchObject({
      status: 200,
      json: { earn: { points: 10, skips: [], error: null } },
    });
  });

  it('prices for the kept customer what a plan prices for them as broker', async () => {
    const org = 'org-mg-broker';
    const client = clientAs(org);
    const broker = customerIn(org, 'Broker');
    const kept = customerIn(org, 'Kept');
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });

    await client.pricing.create({
      name: 'Broker’s tea',
      type: 'percentage',
      value: 10,
      productIds: [tea.id],
      brokerCustomerIds: [broker.id],
    });

    await merge(org, kept, broker);

    const priced = await client.pricing.check({
      broker: { type: 'customer', id: kept.id },
      items: [{ itemId: 'a', productId: tea.id, quantity: 1, price: 1_000 }],
    });

    expect(priced.map((line) => line.value)).toEqual([100]);
  });
});
