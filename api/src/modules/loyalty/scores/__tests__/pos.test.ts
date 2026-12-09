import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { loyalty } from '#/test/fake-loyalty.ts';
import { LOYALTY_ACTIONS } from '#/loyalty-manifest.ts';
import { runAction } from '#/modules/automations/actions.ts';
import { deliverJobs, deliverQueued } from '#/test/jobs.ts';
import { customerIn, movesOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, earnRow, tableOf, tillIn } from './helpers.ts';

// A POS order's points: what a till pushed paid stands, so its points follow in a job once the
// push commits: core takes what it paid with points, and it earns. The office changing its
// payments pays before the change commits. What the till asks while it takes the order is
// `till.test.ts`.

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

/** A till (`tillIn`) pushing orders, and the customer's order of 10_000, 2_000 of it in points. */
const setUp = async (orgId: string) => {
  const till = await tillIn(orgId);

  const push = async (...orders: unknown[]) =>
    Saved.parse((await app.callPos(till.token, '/orders', { orders })).json).orders;

  const order = (fields: Record<string, unknown> = {}) => ({
    id: 'a',
    number: 'N-1',
    createdAt: '2026-11-14T02:00:00Z',
    paidAt: '2026-11-14T02:05:00Z',
    status: 'complete',
    cashAmount: 8_000,
    paidAmounts: [{ type: till.points, amount: 2_000 }],
    buyerType: 'customer',
    buyerId: till.customer.id,
    lines: [{ productId: till.tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
    ...fields,
  });

  return { ...till, push, order };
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

  it('earns what core takes, and shows a payment it refuses on the order and its buyer', async () => {
    const org = 'org-sp2';
    const { client, program, customer, push, order, points, tea } = await setUp(org);

    // Between the till's check and its push the customer spent the points elsewhere: the push
    // asks for 60 of the 50 held.
    const [saved] = await push(
      order({
        cashAmount: 14_000,
        paidAmounts: [{ type: points, amount: 6_000 }],
        lines: [{ productId: tea.id, name: 'Tea', quantity: 4, unitPrice: 5_000 }],
      }),
    );

    const id = saved?.id ?? '';

    expect(saved?.error).toBeUndefined();
    await pointsJobs(org);

    // The payment stays refused; what the money paid earns does not wait for it.
    expect(pointsOf(org, customer, program.id)).toBe(50 + 14);
    expect(movesOf(org, customer)).toEqual([
      ['adjust', 50],
      ['earn', 14],
    ]);

    // The till's sale stands paid with points core never took: the order's timeline and the
    // buyer's say so, and why.
    expect((await client.posOrders.get({ id })).paidAmounts).toEqual([
      { type: points, amount: 6_000 },
    ]);
    expect(
      (await eventsOf(org)).filter((event) => event.type === 'sales.loyalty.payment_refused'),
    ).toMatchObject([
      {
        entityType: 'sales.pos_order',
        entityId: id,
        subjectId: customer.id,
        summary: 'Points payment of 60 points refused: Not enough points: 50 available',
        payload: { programId: program.id, points: 60 },
      },
    ]);

    // The office takes the rest in cash: the order pays no points and earns on all 20_000.
    await client.posOrders.changePayments({
      id,
      cashAmount: 20_000,
      mobileAmount: 0,
      paidAmounts: [],
    });

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(50 + 20);
  });

  it('earns what an automation gives an order whose points payment core refused', async () => {
    const org = 'org-sp9';
    const { client, program, customer, push, order, points, tea } = await setUp(org);

    const bonus = await client.scoreCampaigns.create({
      title: 'Bonus',
      programId: program.id,
      earnTable: tableOf([earnRow('base', 'percent', { all: 5 })]),
    });

    // The push asks for 100 points of the 50 held: core refuses them, and the money earns 10.
    const [saved] = await push(
      order({
        cashAmount: 10_000,
        paidAmounts: [{ type: points, amount: 10_000 }],
        lines: [{ productId: tea.id, name: 'Tea', quantity: 4, unitPrice: 5_000 }],
      }),
    );

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(60);

    // An automation gives the buyer 5% of what the order paid with money, as a second campaign.
    const earned = await runAction(
      { orgId: org, userId: 'automation-owner', automationId: 'auto-1', runId: 'run-1' },
      LOYALTY_ACTIONS.earnPoints,
      'run-1:step-1',
      {
        input: { campaignId: bonus.id, orderId: saved?.id ?? '' },
        context: { subject: { type: 'customer', id: customer.id } },
      },
    );

    expect(earned).toEqual({ points: 5 });
    expect(pointsOf(org, customer, program.id)).toBe(65);
  });

  it('keeps the rows an automation earned an order under when the office changes its payments', async () => {
    const org = 'org-sp10';
    const { client, program, customer, push, order } = await setUp(org);

    // A campaign earning 10% and a bonus of 5; the automation gives the bonus alone.
    const campaign = await client.scoreCampaigns.create({
      title: 'Welcome',
      programId: program.id,
      earnTable: tableOf([
        earnRow('base', 'percent', { all: 10 }),
        earnRow('bonus', 'fixed', { all: 5 }),
      ]),
    });

    const bonus = campaign.earnTable.rows.find((row) => row.kind === 'bonus')?.key ?? '';
    const [saved] = await push(order());
    const id = saved?.id ?? '';

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(38);

    await runAction(
      { orgId: org, userId: 'automation-owner', automationId: 'auto-1', runId: 'run-1' },
      LOYALTY_ACTIONS.earnPoints,
      'run-1:step-1',
      {
        input: { campaignId: campaign.id, orderId: id, rowKeys: bonus },
        context: { subject: { type: 'customer', id: customer.id } },
      },
    );

    expect(pointsOf(org, customer, program.id)).toBe(43);

    // The office records the money as paid by card: the same total, the same points.
    await client.posOrders.changePayments({
      id,
      cashAmount: 0,
      mobileAmount: 8_000,
      paidAmounts: (await client.posOrders.get({ id })).paidAmounts,
    });

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(43);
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

  it('earns an order under the campaign it earned under, after its POS moved to another', async () => {
    const org = 'org-sp8';
    const { client, program, customer, push, order, points, earnUnder } = await setUp(org);
    const [saved] = await push(order());
    const id = saved?.id ?? '';

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(50 - 20 + 8);

    // From now on the POS earns 20% of what is paid with money.
    const autumn = await client.scoreCampaigns.create({
      title: 'Autumn',
      programId: program.id,
      earnTable: tableOf([earnRow('base', 'percent', { all: 20 })]),
    });

    await earnUnder(autumn.id);

    // Core delivering the order's job again earns nothing more.
    await deliverJobs(app, org, 'loyalty.points', 2);
    expect(pointsOf(org, customer, program.id)).toBe(38);

    // The office's change of payments earns 10% of the 7_000 paid with money, as the order did.
    await client.posOrders.changePayments({
      id,
      cashAmount: 7_000,
      mobileAmount: 0,
      paidAmounts: [{ type: points, amount: 3_000 }],
    });

    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(50 - 30 + 7);

    // A new order earns under the POS's campaign: 20% of its 10_000.
    await push(order({ id: 'b', number: 'N-2', cashAmount: 10_000, paidAmounts: [] }));
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(27 + 20);

    // The first order's return gives back all it paid and earned.
    await push(order({ status: 'return' }));
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(50 + 20);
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
