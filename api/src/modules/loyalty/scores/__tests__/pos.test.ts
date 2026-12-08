import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addProgram, givePoints, loyalty } from '#/test/fake-loyalty.ts';
import { deliverJobs, deliverQueued } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn } from './helpers.ts';

// A POS order's points: what a till pushed paid stands, so its points follow in a job once the
// push commits: core takes what it paid with points, and it earns. The office changing its
// payments pays before the change commits. While the till takes the order it asks sales what the
// buyer holds and may pay; it can't take points without the internet.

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

const pointsJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.points');

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/** A request the API refused, with why: its own check, or core's. */
const Refused = z.object({
  status: z.union([z.literal(400), z.literal(409)]),
  json: z.object({ message: z.string() }),
});

/** A till earning 10% of what is paid with money, and taking points for half a sale; 50 held. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);

  const { program, campaign } = await campaignIn(client, orgId, 10);
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const customer = customerIn(orgId);

  const { token, paymentTypes } = await client.pos.create({
    name: 'Till',
    paymentTypes: [
      { type: 'card', title: 'Card' },
      { programId: program.id, maxShare: 50 },
    ],
    earnCampaignId: campaign.id,
  });

  // The programme's payment type, keyed by the programme.
  const points = paymentTypes.find((row) => row.programId)?.type ?? '';

  await givePoints(orgId, ownerOf(customer), program.id, 50);

  const push = async (...orders: unknown[]) =>
    Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

  const order = (fields: Record<string, unknown> = {}) => ({
    id: 'a',
    number: 'N-1',
    createdAt: '2026-11-14T02:00:00Z',
    paidAt: '2026-11-14T02:05:00Z',
    status: 'complete',
    cashAmount: 8_000,
    paidAmounts: [{ type: points, amount: 2_000 }],
    buyerType: 'customer',
    buyerId: customer.id,
    lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
    ...fields,
  });

  return { client, program, campaign, customer, token, push, order, points, tea };
};

describe('POS order points in core', () => {
  it('pays with points and earns on the money paid once the push commits; a return gives both back', async () => {
    const org = 'org-sp1';
    const { program, customer, push, order } = await setUp(org);

    const [saved] = await push(order());

    expect(saved?.error).toBeUndefined();
    await pointsJobs(org);

    // 2_000 paid with 20 points; 10% of the 8_000 paid with money earns 8.
    expect(pointsOf(org, customer, program.id)).toBe(50 - 20 + 8);

    // What it paid comes first: a sale never pays with the points it earns.
    expect(loyalty.entries(org).filter((entry) => entry.targetId === saved?.id)).toMatchObject([
      { kind: 'spend', amount: -20, targetType: 'pos_order' },
      { kind: 'earn', amount: 8, targetType: 'pos_order' },
    ]);

    // A repeated push, and every job delivered again, change nothing.
    await push(order({ status: 'done' }));
    await deliverJobs(app, org, 'loyalty.points', 2);
    expect(pointsOf(org, customer, program.id)).toBe(38);

    await push(order({ status: 'return' }));
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(50);
    expect(movesOf(org, customer)).toEqual([
      ['adjust', 50],
      ['spend', -20],
      ['earn', 8],
      ['reverse', 20],
      ['reverse', -8],
    ]);
  });

  it('earns what core takes and leaves a payment it refuses, while the till’s sale stands', async () => {
    const org = 'org-sp2';
    const { program, customer, push, order, points, tea } = await setUp(org);

    // Between the till's check and its push the customer spent the points elsewhere: the push
    // asks for 60 of the 50 held.
    const [saved] = await push(
      order({
        cashAmount: 14_000,
        paidAmounts: [{ type: points, amount: 6_000 }],
        lines: [{ productId: tea.id, name: 'Tea', quantity: 4, unitPrice: 5_000 }],
      }),
    );

    expect(saved?.error).toBeUndefined();
    await pointsJobs(org);

    // The payment stays refused; what the money paid earns does not wait for it.
    expect(pointsOf(org, customer, program.id)).toBe(50 + 14);
    expect(movesOf(org, customer)).toEqual([
      ['adjust', 50],
      ['earn', 14],
    ]);
  });

  it('pays before the office’s change of payments commits, refusing what the rules refuse', async () => {
    const org = 'org-sp3';
    const { client, program, customer, push, order, points } = await setUp(org);
    const [saved] = await push(order());
    const id = saved?.id ?? '';

    await pointsJobs(org);

    await client.posOrders.changePayments({
      id,
      cashAmount: 7_000,
      mobileAmount: 0,
      paidAmounts: [{ type: points, amount: 3_000 }],
    });

    // 30 points paid now, before any job.
    expect(pointsOf(org, customer, program.id)).toBe(50 - 30 + 8);

    // Over half the sale: refused, and the order keeps how it was paid.
    await expect(
      client.posOrders.changePayments({
        id,
        cashAmount: 4_000,
        mobileAmount: 0,
        paidAmounts: [{ type: points, amount: 6_000 }],
      }),
    ).rejects.toThrow('pays at most 50% of a sale');

    expect((await client.posOrders.get({ id })).paidAmounts).toEqual([
      { type: points, amount: 3_000 },
    ]);

    // What it earns follows the money it paid, in the job.
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(50 - 30 + 7);
  });

  it('tells the till the buyer’s points and what the order may pay with them', async () => {
    const { customer, program, token, points } = await setUp('org-sp4');

    const owner = await app.callPos(token, '/loyalty/owner', ownerOf(customer));

    expect(owner).toMatchObject({
      status: 200,
      json: { balances: [{ programId: program.id, programName: program.name, balance: 50 }] },
    });

    const limit = await app.callPos(token, '/loyalty/spend-limit', {
      ...ownerOf(customer),
      paymentType: points,
      totalAmount: 6_000,
    });

    expect(limit).toEqual({
      status: 200,
      json: {
        programName: program.name,
        balance: 50,
        pointValue: 100,
        maxAmount: 3_000,
        blocked: null,
      },
    });
  });

  it('checks a payment the till is about to take, writing nothing', async () => {
    const org = 'org-sp5';
    const { customer, program, token, points } = await setUp(org);

    const sale = {
      ...ownerOf(customer),
      paymentType: points,
      totalAmount: 6_000,
      orderClientId: 'a',
    };

    const check = (body: Record<string, unknown>) =>
      app.callPos(token, '/loyalty/spend-check', { ...sale, ...body });

    const refusal = async (body: Record<string, unknown>) =>
      Refused.parse(await check(body)).json.message;

    // Points pay half a sale at most, and no more than the 50 the customer holds.
    expect(await refusal({ amount: 4_000 })).toContain('at most 50%');
    expect(await refusal({ totalAmount: 20_000, amount: 6_000 })).toContain('Not enough points');
    expect(await refusal({ paymentType: 'cash', amount: 1 })).toContain('not a points payment');

    expect(await check({ amount: 2_000 })).toEqual({ status: 200, json: { points: 20 } });
    expect(pointsOf(org, customer, program.id)).toBe(50);
  });

  it('refuses a programme its POS doesn’t take, though the buyer holds its points', async () => {
    const org = 'org-sp6';
    const { customer, token } = await setUp(org);
    const other = await addProgram(org);

    await givePoints(org, ownerOf(customer), other.id, 50);

    const sale = { ...ownerOf(customer), paymentType: `loyalty_${other.id}`, totalAmount: 6_000 };

    for (const [path, body] of [
      ['/loyalty/spend-limit', sale],
      ['/loyalty/spend-check', { ...sale, amount: 1_000 }],
    ] as const) {
      expect(Refused.parse(await app.callPos(token, path, body)).json.message).toContain(
        'not a points payment of this POS',
      );
    }
  });

  it('tells the till what a sale earns before it is pushed, writing nothing', async () => {
    const org = 'org-sp7';
    const { client, campaign, customer, program, token } = await setUp(org);
    const tea = await addProduct(org, { name: 'Green tea', price: 5_000 });

    const sale = {
      ...ownerOf(customer),
      lines: [{ productId: tea.id, quantity: 2, unitPrice: 5_000, discount: 0 }],
      totalAmount: 10_000,
    };

    expect(await app.callPos(token, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: {
        earn: {
          campaignTitle: campaign.title,
          programName: program.name,
          points: 10,
          skips: [],
          error: null,
        },
      },
    });
    expect(pointsOf(org, customer, program.id)).toBe(50);

    const { token: plain } = await client.pos.create({ name: 'No points' });

    expect(await app.callPos(plain, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: { earn: null },
    });
  });

  it('earns a till’s sale once, not again for the deal the till makes of it', async () => {
    const org = 'org-sp-deal';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org, 10);
    const { pipeline, board, stages } = await pipelineWith(client, ['Sold']);
    const sold = stages[0]?.id ?? '';

    // Deals earn the campaign in Sold, as the office's deals do.
    await client.scoreCampaigns.update({
      ...campaign,
      dealRules: [
        {
          reach: 'specific_stages',
          boardId: board.id,
          pipelineId: pipeline.id,
          earnStageIds: [sold],
          refundStageIds: [],
        },
      ],
    });

    const tea = await addProduct(org, { name: 'Tea', price: 5_000 });
    const customer = customerIn(org);
    const till = await client.pos.create({ name: 'Till', earnCampaignId: campaign.id });

    await client.pos.update({
      id: till.id,
      name: 'Till',
      earnCampaignId: campaign.id,
      cardsConfig: { stageId: sold },
    });

    const sale = (status: string) => ({
      id: 'a',
      number: 'N-1',
      createdAt: '2026-11-14T02:00:00Z',
      paidAt: '2026-11-14T02:05:00Z',
      status,
      cashAmount: 10_000,
      buyerType: 'customer',
      buyerId: customer.id,
      lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
    });

    const pushed = Saved.parse(
      (await app.callPos(till.token, '/orders', { orders: [sale('complete')] })).json,
    ).orders;

    expect(pushed[0]?.error).toBeUndefined();

    await pointsJobs(org);

    // 10% of the 10_000 paid: 10 points, for the order; its deal earns nothing again.
    expect(pointsOf(org, customer, program.id)).toBe(10);
    expect((await client.posOrders.get({ id: pushed[0]?.id ?? '' })).dealId).not.toBeNull();

    // The return takes back all the sale earned.
    await app.callPos(till.token, '/orders', { orders: [sale('return')] });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(0);
  });
});
