import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { POS_STOCK_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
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

  setCoreStock(orgId, tea.id, { branchId: branch.id }, 5);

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

  const teaLeft = () => coreStock(orgId, tea.id, { branchId: branch.id });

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
});

describe('a POS’s stock place', () => {
  it('keeps the only POS’s stock at the empty place', async () => {
    const orgId = 'org-place1';
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });

    setCoreStock(orgId, tea.id, {}, 5);

    const { token } = await clientAs(orgId).pos.create({ name: 'Till', saveRemainder: true });

    await app.callPos(token, '/orders', { orders: [order('a', [line(tea.id, 2)])] });

    expect(coreStock(orgId, tea.id)).toBe(3);
    await expect(app.callPos(token, '/remainders', { productIds: [tea.id] })).resolves.toEqual({
      status: 200,
      json: { remainders: [{ productId: tea.id, remainder: 3, remainders: [] }] },
    });
  });

  it('asks each of several POSes that use stock for a place, and lets them share one', async () => {
    const orgId = 'org-place2';
    const owner = clientAs(orgId);
    const branch = await unitIn(orgId, { kind: 'branch', name: 'Centre' });
    const empty = await owner.pos.create({ name: 'Bar', saveRemainder: true });

    await expect(
      owner.pos.create({ name: 'Till', branchId: branch.id, saveRemainder: true }),
    ).rejects.toMatchObject({ code: 'STOCK_PLACE_EMPTY', data: { name: 'Bar' } });

    // A POS that uses no stock names any branch.
    await expect(owner.pos.create({ name: 'Kiosk', branchId: branch.id })).resolves.toBeTruthy();

    await owner.pos.update({ ...(await owner.pos.get({ id: empty.id })), branchId: branch.id });

    await expect(owner.pos.create({ name: 'Till', checkRemainder: true })).rejects.toMatchObject({
      code: 'STOCK_PLACE_NEEDED',
      data: { field: 'branchId' },
    });
    await expect(
      owner.pos.create({ name: 'Till', branchId: branch.id, saveRemainder: true }),
    ).resolves.toMatchObject({ branchId: branch.id, departmentId: null });
  });

  it('saves the branch and department as one pair: a side left out is none', async () => {
    const orgId = 'org-place3';
    const owner = clientAs(orgId);
    const branch = await unitIn(orgId, { kind: 'branch', name: 'Centre' });
    const department = await unitIn(orgId, { kind: 'department', name: 'Bar' });

    const till = await owner.pos.create({
      name: 'Till',
      branchId: branch.id,
      departmentId: department.id,
      saveRemainder: true,
    });

    const { branchId: _branchId, ...rest } = await owner.pos.get({ id: till.id });

    await expect(owner.pos.update(rest)).resolves.toMatchObject({
      branchId: null,
      departmentId: department.id,
    });
  });

  it('keeps each order’s goods at the place they moved at, after the POS moves', async () => {
    const orgId = 'org-place5';

    const { tea, branch, posId, push, take, teaLeft } = await setUp(orgId, {
      checkRemainder: true,
    });

    const owner = clientAs(orgId);
    const east = await unitIn(orgId, { kind: 'branch', name: 'East' });

    const moveTo = async (branchId: string) =>
      owner.pos.update({ ...(await owner.pos.get({ id: posId })), branchId });

    setCoreStock(orgId, tea.id, { branchId: east.id }, 5);

    // Taken at the centre, then the POS moves east before the cashier is paid.
    await push(unpaid('a', [line(tea.id, 2)]));
    await take('a');
    await moveTo(east.id);
    const [sold] = await push(order('a', [line(tea.id, 2)]));

    expect(teaLeft()).toBe(3);
    expect(coreStock(orgId, tea.id, { branchId: east.id })).toBe(5);

    // Paid in the east, then the POS moves back: its return comes back to the east.
    const [eastSale] = await push(order('b', [line(tea.id, 1)]));

    expect(coreStock(orgId, tea.id, { branchId: east.id })).toBe(4);
    await moveTo(branch.id);
    await push({
      ...order('b', [line(tea.id, 1)]),
      status: 'return',
      returnInfo: { cashAmount: 1_000, returnedAt: '2026-12-20T03:00:00Z' },
    });

    expect(coreStock(orgId, tea.id, { branchId: east.id })).toBe(5);
    expect(teaLeft()).toBe(3);
    expect(coreStockDoc(orgId, 'pos_order', sold?.id ?? '')?.lines).toEqual([
      expect.objectContaining({ branchId: branch.id, count: -2 }),
    ]);
    expect(coreStockDoc(orgId, 'pos_order', eastSale?.id ?? '')?.lines).toEqual([]);
  });

  it('keeps no stock for a POS waiting for its place, and says so', async () => {
    const orgId = 'org-place4';
    const owner = clientAs(orgId);
    const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
    const branch = await unitIn(orgId, { kind: 'branch', name: 'Centre' });
    const waiting = await owner.pos.create({ name: 'Bar' });

    await owner.pos.create({ name: 'Till', branchId: branch.id, saveRemainder: true });
    // A POS from before erxes kept stock: it kept stock with neither a branch nor a department.
    await withOrg(orgId, (tx) =>
      tx.update(pos).set({ saveRemainder: true }).where(eq(pos.id, waiting.id)),
    );

    await expect(owner.pos.get({ id: waiting.id })).resolves.toMatchObject({
      needsStockPlace: true,
    });

    await app.callPos(waiting.token, '/orders', { orders: [order('a', [line(tea.id, 2)])] });

    expect(stockSent(orgId)).toEqual([]);
    await expect(
      app.callPos(waiting.token, '/remainders', { productIds: [tea.id] }),
    ).resolves.toMatchObject({ status: 400 });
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
