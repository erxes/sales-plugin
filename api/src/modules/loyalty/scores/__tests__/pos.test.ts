import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addWallet, givePoints, loyaltyCalls } from '#/test/fake-loyalty-reads.ts';
import { deliverQueued, deliverScheduled } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn } from './helpers.ts';

// A POS order's points: what a till pushed paid stands, so its points follow in a job once the
// push commits; the office changing its payments pays before the change commits. The till asks
// core's balance and quote while it takes the order.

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

const heal = (orgId: string) => deliverScheduled(app, orgId, 'loyalty.heal');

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

  const { wallet, campaign } = await campaignIn(
    client,
    orgId,
    10,
    {},
    {
      spendRules: { minBalance: null, maxShare: 50, step: null },
    },
  );

  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const customer = customerIn(orgId);

  const { token, paymentTypes } = await client.pos.create({
    name: 'Till',
    paymentTypes: [{ type: 'card', title: 'Card' }, { walletId: wallet.id }],
    earnCampaignId: campaign.id,
  });

  // The wallet's payment type, keyed by the wallet.
  const points = paymentTypes.find((row) => row.walletId)?.type ?? '';

  givePoints(orgId, ownerOf(customer), wallet.id, 50);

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

  return { client, wallet, campaign, customer, token, push, order, points, tea };
};

describe('POS order points in core', () => {
  it('pays with points and earns on the money paid once the push commits; a return gives both back', async () => {
    const org = 'org-sp1';
    const { wallet, campaign, customer, push, order } = await setUp(org);

    const [saved] = await push(order());

    expect(saved?.error).toBeUndefined();
    await settleJobs(org);

    // 2_000 paid with 20 points; 10% of the 8_000 paid with money earns 8.
    expect(pointsOf(org, customer, wallet.id)).toBe(50 - 20 + 8);

    // What it paid comes first: a sale never pays with the points it earns.
    expect(loyaltyCalls(org, 'settle').map((call) => call.input)).toMatchObject([
      { direction: 'spend', points: 20, targetType: 'pos_order', targetId: saved?.id },
      {
        direction: 'earn',
        points: 8,
        ruleRef: campaign.id,
        targetType: 'pos_order',
        purchase: { amount: 10_000 },
      },
    ]);

    // A repeated push changes nothing.
    await push(order({ status: 'done' }));
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(38);

    await push(order({ status: 'return' }));
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(50);
    expect(movesOf(org, customer)).toEqual([
      ['spend', -20],
      ['earn', 8],
      ['refund_spend', 20],
      ['reverse', -8],
    ]);
  });

  it('earns what core takes and leaves a payment it refuses, while the till’s sale stands', async () => {
    const org = 'org-sp2';
    const { wallet, customer, push, order, points, tea } = await setUp(org);

    // Offline, the till took 60 points of a 20_000 sale; the customer holds 50.
    const [saved] = await push(
      order({
        cashAmount: 14_000,
        paidAmounts: [{ type: points, amount: 6_000 }],
        lines: [{ productId: tea.id, name: 'Tea', quantity: 4, unitPrice: 5_000 }],
      }),
    );

    expect(saved?.error).toBeUndefined();
    await settleJobs(org);

    // The payment stays refused; what the money paid earns does not wait for it.
    expect(pointsOf(org, customer, wallet.id)).toBe(50 + 14);
    expect(movesOf(org, customer)).toEqual([['earn', 14]]);
  });

  it('pays before the office’s change of payments commits, refusing what core refuses', async () => {
    const org = 'org-sp3';
    const { client, wallet, customer, push, order, points } = await setUp(org);
    const [saved] = await push(order());
    const id = saved?.id ?? '';

    await settleJobs(org);

    await client.posOrders.changePayments({
      id,
      cashAmount: 7_000,
      mobileAmount: 0,
      paidAmounts: [{ type: points, amount: 3_000 }],
    });

    // 30 points paid now, before any job.
    expect(pointsOf(org, customer, wallet.id)).toBe(50 - 30 + 8);

    // Over half the sale: core refuses, and the order keeps how it was paid.
    await expect(
      client.posOrders.changePayments({
        id,
        cashAmount: 4_000,
        mobileAmount: 0,
        paidAmounts: [{ type: points, amount: 6_000 }],
      }),
    ).rejects.toMatchObject({ code: 'SPEND_RULE' });

    expect((await client.posOrders.get({ id })).paidAmounts).toEqual([
      { type: points, amount: 3_000 },
    ]);

    // What it earns follows the money it paid, in the job.
    await settleJobs(org);
    expect(pointsOf(org, customer, wallet.id)).toBe(50 - 30 + 7);
  });

  it('tells the till the buyer’s points and what the order may pay with them', async () => {
    const { customer, wallet, token, points } = await setUp('org-sp4');

    const owner = await app.callPos(token, '/loyalty/owner', ownerOf(customer));

    expect(owner).toMatchObject({
      status: 200,
      json: {
        account: { status: 'active', balances: [{ walletId: wallet.id, balance: 50, pending: 0 }] },
      },
    });

    const limit = await app.callPos(token, '/loyalty/spend-limit', {
      ...ownerOf(customer),
      paymentType: points,
      totalAmount: 6_000,
    });

    expect(limit).toEqual({
      status: 200,
      json: {
        walletName: wallet.name,
        balance: 50,
        pointValue: 100,
        step: null,
        maxAmount: 3_000,
        blocked: null,
      },
    });

    const nobody = await app.callPos(token, '/loyalty/owner', ownerOf(customerIn('org-sp4')));

    expect(nobody).toEqual({ status: 200, json: { account: null } });
  });

  it('takes the points of a payment as the till takes it, refusing what core refuses', async () => {
    const org = 'org-sp5';
    const { customer, wallet, token, points } = await setUp(org);

    const sale = {
      ...ownerOf(customer),
      paymentType: points,
      totalAmount: 6_000,
      orderClientId: 'a',
    };

    const take = (body: Record<string, unknown>) =>
      app.callPos(token, '/loyalty/spend', { ...sale, ...body });

    const refusal = async (body: Record<string, unknown>) =>
      Refused.parse(await take(body)).json.message;

    // Points pay half a sale at most, and no more than the 50 the customer holds.
    expect(await refusal({ amount: 4_000 })).toContain('at most 50%');
    expect(await refusal({ totalAmount: 20_000, amount: 6_000 })).toContain('not enough points');
    expect(await refusal({ paymentType: 'cash', amount: 1 })).toContain('not a points payment');
    expect(pointsOf(org, customer, wallet.id)).toBe(50);

    expect(await take({ amount: 2_000 })).toEqual({ status: 200, json: { points: 20 } });
    expect(pointsOf(org, customer, wallet.id)).toBe(30);
  });

  it('refuses a wallet its POS doesn’t take, though the buyer holds its points', async () => {
    const org = 'org-sp6';
    const { customer, token } = await setUp(org);
    const other = addWallet(org);

    givePoints(org, ownerOf(customer), other.id, 50);

    const sale = { ...ownerOf(customer), paymentType: `loyalty_${other.id}`, totalAmount: 6_000 };

    for (const [path, body] of [
      ['/loyalty/spend-limit', sale],
      ['/loyalty/spend', { ...sale, orderClientId: 'a', amount: 1_000 }],
    ] as const) {
      expect(Refused.parse(await app.callPos(token, path, body)).json.message).toContain(
        'not a points payment of this POS',
      );
    }
  });

  it('tells the till what a sale earns before it is pushed, writing nothing', async () => {
    const org = 'org-sp7';
    const { client, campaign, customer, wallet, token } = await setUp(org);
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
          walletName: wallet.name,
          points: 10,
          skips: [],
          error: null,
        },
      },
    });
    expect(pointsOf(org, customer, wallet.id)).toBe(50);

    const { token: plain } = await client.pos.create({ name: 'No points' });

    expect(await app.callPos(plain, '/loyalty/earn-preview', sale)).toEqual({
      status: 200,
      json: { earn: null },
    });
  });

  it('earns a till’s sale once, not again for the deal the till makes of it', async () => {
    const org = 'org-sp-deal';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client, org, 10);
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

    await settleJobs(org);

    // 10% of the 10_000 paid: 10 points, for the order.
    expect(pointsOf(org, customer, wallet.id)).toBe(10);

    const order = await client.posOrders.get({ id: pushed[0]?.id ?? '' });

    expect(order.dealId).not.toBeNull();

    // The hourly pass, with no save of anything: the order's deal earns nothing again.
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(10);

    // The return takes back all the sale earned.
    await app.callPos(till.token, '/orders', { orders: [sale('return')] });
    await settleJobs(org);
    expect(await heal(org)).toBe(204);
    expect(pointsOf(org, customer, wallet.id)).toBe(0);
  });
});
