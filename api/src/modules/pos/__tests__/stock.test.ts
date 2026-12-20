import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { POS_STOCK_JOB } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, unitIn } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import {
  coreStock,
  coreStockDoc,
  setCoreStock,
  setStockDown,
  stockSent,
} from '#/test/fake-stock.ts';
import { deliverJobs } from '#/test/jobs.ts';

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

const Saved = z.object({
  orders: z.array(z.object({ clientId: z.string(), id: z.string().optional() })),
});

const Taken = z.object({
  short: z.array(z.object({ productId: z.string(), remainder: z.number() })),
});

/** A line of `quantity` at `unitPrice`. */
const line = (productId: string, quantity: number, unitPrice = 1_000) => ({
  productId,
  name: productId,
  quantity,
  unitPrice,
});

/** The till's order `id`: paid for its lines' amount, or unpaid. */
const order = (
  id: string,
  lines: ReturnType<typeof line>[],
  fields: Record<string, unknown> = {},
) => {
  const total = lines.reduce((sum, one) => sum + one.quantity * one.unitPrice, 0);

  return {
    id,
    number: `N-${id}`,
    createdAt: '2026-12-20T02:00:00Z',
    paidAt: '2026-12-20T02:05:00Z',
    status: 'complete',
    cashAmount: total,
    lines,
    ...fields,
  };
};

const unpaid = (id: string, lines: ReturnType<typeof line>[]) =>
  order(id, lines, { paidAt: null, status: 'new', cashAmount: 0 });

/**
 * An organisation with a branch, tea (goods, 5 in stock), a cooked dish (a service), crisps (goods
 * in a category the POS sells without stock), and a POS there with `settings`.
 */
const setUp = async (orgId: string, settings: Record<string, unknown> = {}) => {
  const branch = await unitIn(orgId, { kind: 'branch', name: 'Centre' });
  const snacks = await addCategory(orgId, 'Snacks');
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const dish = await addProduct(orgId, { name: 'Soup', price: 9_000, kind: 'service' });
  const crisps = await addProduct(orgId, { name: 'Crisps', price: 2_000, categoryId: snacks.id });

  setCoreStock(orgId, tea.id, branch.id, 5);

  const { id: posId, token } = await clientAs(orgId).pos.create({
    name: 'Till',
    branchId: branch.id,
    saveRemainder: true,
    checkExcludeCategoryIds: [snacks.id],
    ...settings,
  });

  const push = async (...orders: Record<string, unknown>[]) =>
    Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

  const take = async (id: string) =>
    Taken.parse((await app.callPos(token, '/stock/take', { id })).json);

  const teaLeft = () => coreStock(orgId, tea.id, branch.id);

  return { branch, tea, dish, crisps, posId, token, push, take, teaLeft };
};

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

  it('needs a branch to keep stock', async () => {
    await expect(
      clientAs('org-stock4').pos.create({ name: 'Till', saveRemainder: true }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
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
    expect(coreStock(orgId, crisps.id, branch.id)).toBe(-2);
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
