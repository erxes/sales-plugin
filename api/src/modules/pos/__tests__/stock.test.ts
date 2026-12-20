import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { POS_STOCK_JOB } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import {
  coreStock,
  coreStockDoc,
  raceNextSend,
  setCoreStock,
  setStockDown,
  setStockRefusal,
  stockSent,
} from '#/test/fake-stock.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { line, order, setUp as setUpWith, unpaid } from './stockSetup.ts';

// Core signs jobs; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const setUp = (orgId: string, settings: Record<string, unknown> = {}) =>
  setUpWith(app, orgId, settings);

describe('POS orders in core’s stock', () => {
  it('takes a paid order’s goods out of core once, retried or not, and gives them back on return', async () => {
    const orgId = 'org-stock1';
    const { tea, dish, push, teaLeft } = await setUp(orgId);
    const sale = order('a', [line(tea.id, 2), line(dish.id, 1), line(tea.id, 1)]);

    const [saved] = await push(sale);
    const id = saved?.id ?? '';

    expect(teaLeft()).toBe(2);
    // The soup is a service: it moves no stock.
    expect(coreStockDoc(orgId, 'pos_order', id)?.lines).toEqual([
      expect.objectContaining({ productId: tea.id, count: -3 }),
    ]);

    // The till pushes it again, and core's queue delivers the job the push made, twice.
    await push(sale);
    await deliverJobs(app, orgId, POS_STOCK_JOB);
    await deliverJobs(app, orgId, POS_STOCK_JOB);

    expect(teaLeft()).toBe(2);

    await push({
      ...sale,
      status: 'return',
      returnInfo: { cashAmount: sale.cashAmount, returnedAt: '2026-12-20T03:00:00Z' },
    });

    expect(teaLeft()).toBe(5);
    expect(coreStockDoc(orgId, 'pos_order', id)?.lines).toEqual([]);
  });

  it('sends the sale once core answers again, through its job', async () => {
    const orgId = 'org-stock2';
    const { tea, push, teaLeft } = await setUp(orgId);

    setStockDown(orgId, true);
    const anId: unknown = expect.any(String);

    await expect(push(order('a', [line(tea.id, 2)]))).resolves.toEqual([
      { clientId: 'a', id: anId },
    ]);
    expect(teaLeft()).toBe(5);

    setStockDown(orgId, false);
    expect(await deliverJobs(app, orgId, POS_STOCK_JOB)).toEqual([204]);
    expect(teaLeft()).toBe(3);
  });

  it('moves nothing for a POS that doesn’t keep stock', async () => {
    const orgId = 'org-stock3';
    const { tea, push, teaLeft } = await setUp(orgId, { saveRemainder: false });

    await push(order('a', [line(tea.id, 2)]));

    expect(teaLeft()).toBe(5);
    expect(stockSent(orgId)).toEqual([]);
  });
});

describe('what the till can sell', () => {
  it('never sells stock in expired or held lots', async () => {
    const orgId = 'org-lots1';
    const { tea, branch, push, take, token } = await setUp(orgId, { checkRemainder: true });

    // Of 5 on hand, one is past its day and one is on hold for a quality check.
    setCoreStock(orgId, tea.id, { branchId: branch.id }, 5, { expired: 1, held: 1 });

    await expect(app.callPos(token, '/remainders', { productIds: [tea.id] })).resolves.toEqual({
      status: 200,
      json: { remainders: [{ productId: tea.id, remainder: 3, remainders: [] }] },
    });

    await push(unpaid('a', [line(tea.id, 4)]));
    await expect(take('a')).resolves.toEqual({ short: [{ productId: tea.id, remainder: 3 }] });

    await push(unpaid('a', [line(tea.id, 3)]));
    await expect(take('a')).resolves.toEqual({ short: [] });
  });

  it('keeps fractions as core does: 0.1 and 0.2 kg sold leave 2.2 of 2.5', async () => {
    const orgId = 'org-lots2';
    const { tea, branch, push, teaLeft, token } = await setUp(orgId);

    setCoreStock(orgId, tea.id, { branchId: branch.id }, 2.5);

    const [sold] = await push(order('a', [line(tea.id, 0.1), line(tea.id, 0.2)]));

    expect(coreStockDoc(orgId, 'pos_order', sold?.id ?? '')?.lines).toEqual([
      expect.objectContaining({ productId: tea.id, count: -0.3 }),
    ]);
    expect(teaLeft()).toBe(2.2);
    await expect(app.callPos(token, '/remainders', { productIds: [tea.id] })).resolves.toEqual({
      status: 200,
      json: { remainders: [{ productId: tea.id, remainder: 2.2, remainders: [] }] },
    });
  });
});

describe('POS stock documents in order, and core’s final refusals', () => {
  it('never loses a take’s stock check to another send of its document that got there first', async () => {
    const orgId = 'org-order1';
    const { tea, branch, push, take, teaLeft } = await setUp(orgId, { checkRemainder: true });

    await push(unpaid('a', [line(tea.id, 6)]));
    // An old send of the order's document lands first, at a newer version, taking nothing.
    raceNextSend(orgId, [{ productId: tea.id, branchId: branch.id, count: 0 }]);

    await expect(take('a')).resolves.toEqual({ short: [{ productId: tea.id, remainder: 5 }] });
    expect(teaLeft()).toBe(5);
  });

  it('stops sending a document core refuses for good, and logs it', async () => {
    const orgId = 'org-order2';
    const { tea, push, teaLeft } = await setUp(orgId);

    setStockRefusal(orgId, 'INVALID_STOCK_PLACE');
    await push(order('a', [line(tea.id, 2)]));

    // Its job is done: core's queue never sends it again for the same refusal.
    expect(await deliverJobs(app, orgId, POS_STOCK_JOB)).toEqual([204]);
    setStockRefusal(orgId, null);
    expect(await deliverJobs(app, orgId, POS_STOCK_JOB, 1, true)).toEqual([]);
    expect(teaLeft()).toBe(5);
  });

  it('tells the till in plain words when core won’t keep goods at its POS’s place', async () => {
    const orgId = 'org-order3';
    const { tea, push, token } = await setUp(orgId, { checkRemainder: true });

    setStockRefusal(orgId, 'EMPTY_STOCK_PLACE');
    await push(unpaid('a', [line(tea.id, 2)]));

    await expect(app.callPos(token, '/stock/take', { id: 'a' })).resolves.toMatchObject({
      status: 400,
      json: {
        message:
          'erxes can’t keep goods at this POS’s place: give it a branch or department of its own in its erxes settings',
      },
    });
  });
});

describe('the till taking stock before it closes an order', () => {
  it('refuses to sell more than core has, and takes it all or nothing', async () => {
    const orgId = 'org-take1';

    const { tea, push, take, teaLeft } = await setUp(orgId, {
      checkRemainder: true,
    });

    await push(unpaid('a', [line(tea.id, 6)]));
    await expect(take('a')).resolves.toEqual({ short: [{ productId: tea.id, remainder: 5 }] });
    expect(teaLeft()).toBe(5);

    // The cashier takes one off and closes it: core takes the five, so another till can't.
    await push(unpaid('a', [line(tea.id, 5)]));
    await expect(take('a')).resolves.toEqual({ short: [] });
    expect(teaLeft()).toBe(0);

    await push(unpaid('b', [line(tea.id, 1)]));
    await expect(take('b')).resolves.toEqual({ short: [{ productId: tea.id, remainder: 0 }] });
  });

  it('sells a category the POS excludes without stock, and still takes it out', async () => {
    const orgId = 'org-take2';

    const { tea, crisps, branch, push, take, teaLeft } = await setUp(orgId, {
      checkRemainder: true,
    });

    await push(unpaid('a', [line(tea.id, 1), line(crisps.id, 2)]));

    await expect(take('a')).resolves.toEqual({ short: [] });
    expect(teaLeft()).toBe(4);
    expect(coreStock(orgId, crisps.id, { branchId: branch.id })).toBe(-2);
  });

  it('keeps the take when the order is paid, and gives it back when the till cancels it', async () => {
    const orgId = 'org-take3';

    const { tea, push, take, teaLeft, token } = await setUp(orgId, {
      checkRemainder: true,
    });

    await push(unpaid('a', [line(tea.id, 2)]));
    await take('a');
    await push(order('a', [line(tea.id, 2)]));

    expect(teaLeft()).toBe(3);

    await push(unpaid('b', [line(tea.id, 3)]));
    await take('b');
    expect(teaLeft()).toBe(0);

    await expect(app.callPos(token, '/orders/cancel', { id: 'b' })).resolves.toEqual({
      status: 200,
      json: { clientId: 'b' },
    });
    expect(teaLeft()).toBe(3);
  });

  it('only compares on a POS that doesn’t keep stock', async () => {
    const orgId = 'org-take4';

    const { tea, push, take, teaLeft } = await setUp(orgId, {
      checkRemainder: true,
      saveRemainder: false,
    });

    await push(unpaid('a', [line(tea.id, 6)]));
    await expect(take('a')).resolves.toEqual({ short: [{ productId: tea.id, remainder: 5 }] });

    await push(unpaid('a', [line(tea.id, 2)]));
    await expect(take('a')).resolves.toEqual({ short: [] });
    expect(teaLeft()).toBe(5);
  });

  it('shows the till what core can sell of its goods at the POS’s branch', async () => {
    const orgId = 'org-take5';

    const { tea, dish, push, take, token } = await setUp(orgId, {
      checkRemainder: true,
    });

    await push(unpaid('a', [line(tea.id, 2)]));
    await take('a');

    await expect(
      app.callPos(token, '/remainders', { productIds: [tea.id, dish.id] }),
    ).resolves.toEqual({
      status: 200,
      json: { remainders: [{ productId: tea.id, remainder: 3, remainders: [] }] },
    });
  });
});
