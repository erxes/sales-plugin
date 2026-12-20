import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, unitIn } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { coreStock, coreStockDoc, setCoreStock, stockSent } from '#/test/fake-stock.ts';
import { line, order, setUp as setUpWith, unpaid } from './stockSetup.ts';

// Where a POS keeps its stock in core: a branch and department pair, the empty one included.

const app = await startApp();

afterAll(app.close);

const setUp = (orgId: string, settings: Record<string, unknown> = {}) =>
  setUpWith(app, orgId, settings);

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
