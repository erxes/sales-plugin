import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct, mergeContacts } from '#/test/fake-core.ts';
import { addProgram } from '#/test/fake-loyalty.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { customerIn, pointsOf } from '../../loyalty/__tests__/helpers.ts';
import { drain } from '../../loyalty/assignments/__tests__/helpers.ts';
import { campaignIn, dealIn } from '../../loyalty/scores/__tests__/helpers.ts';

// Core merged a customer into another, and moved their points to the kept one: what sales picked
// the merged-away customer for (a deal, an assignment's audience, a pricing plan's broker) holds
// for the kept one, and so does what a deal stands at in core.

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

/** Core merges `from` into `into`, and tells sales. */
const merge = async (orgId: string, into: { id: string }, from: { id: string }) => {
  mergeContacts(orgId, 'customer', into.id, [from.id]);

  const merged = await deliverEvent(
    app,
    orgId,
    'core.customer.merged',
    { subjectId: into.id },
    { mergedIds: [from.id] },
  );

  expect(merged.status).toBe(204);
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
