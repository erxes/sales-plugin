import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { connect } from '#/modules/erkhet/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, unitIn } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { startEcommerce } from '#/test/fake-ecommerce.ts';
import { startErkhet } from '#/test/fake-erkhet.ts';
import { refusePlugin } from '#/test/fake-plugins.ts';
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

const ecommerce = await startEcommerce();
const erkhet = await startErkhet();
const app = await startApp();

beforeEach(() => {
  ecommerce.control.down = false;
  ecommerce.control.refuse = null;
});

afterAll(async () => {
  app.close();
  await ecommerce.close();
  await erkhet.close();
});

const runMoves = (orgId: string) => deliverJobs(app, orgId, 'store_stock.move');

/** A till at a branch (none: `branch` false), selling tea and buns. */
const setUp = async (orgId: string, branch = true) => {
  const shop = await unitIn(orgId, { kind: 'branch', name: 'Shop', code: 'SH' });
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_500, code: `T-${orgId}` });
  const bun = await addProduct(orgId, { name: 'Bun', price: 2_000 });
  const bag = await addProduct(orgId, { name: 'Bag', price: 500 });

  const { id: posId, token } = await clientAs(orgId).pos.create({
    name: 'Demo Cafe',
    ...(branch && { branchId: shop.id }),
  });

  return { shop, tea, bun, bag, posId, token };
};

const paidOrder = (
  id: string,
  lines: { productId: string; quantity: number; isPackage?: boolean }[],
) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-25T02:00:00Z',
  paidAt: '2026-11-25T02:05:00Z',
  status: 'complete',
  userId: 'cashier',
  cashAmount: lines.reduce((sum, line) => sum + line.quantity * 500, 0),
  lines: lines.map((line) => ({ ...line, name: 'Line', unitPrice: 500 })),
});

const returned = (order: ReturnType<typeof paidOrder>) => ({
  ...order,
  status: 'return',
  returnInfo: { cashAmount: order.cashAmount, returnedAt: '2026-11-25T03:00:00Z' },
});

const Pushed = z.object({ orders: z.array(z.object({ id: z.string() })).length(1) });

/** The sales id of the one order a push saved. */
const savedId = (answer: { json: unknown }) => Pushed.parse(answer.json).orders[0]?.id ?? '';

describe('POS stock from the eCommerce store at its branch', () => {
  it('answers the till with the store’s stock, leaving out what the store doesn’t sell', async () => {
    const orgId = 'org-ss1';
    const { shop, tea, bun, token } = await setUp(orgId);

    ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 4 });

    await expect(
      app.callPos(token, '/remainders', { productIds: [tea.id, bun.id] }),
    ).resolves.toEqual({
      status: 200,
      json: {
        remainders: [
          {
            productId: tea.id,
            remainder: 4,
            remainders: [{ account: `store-${shop.id}`, location: 'Shop online', remainder: 4 }],
          },
        ],
      },
    });
  });

  it('keeps Erkhet’s stock without a branch, a store there, eCommerce or its approval', async () => {
    for (const [orgId, kind] of [
      ['org-ss2a', 'no branch'],
      ['org-ss2b', 'no store'],
      ['org-ss2c', 'not installed'],
      ['org-ss2d', 'not approved'],
    ] as const) {
      await connect(orgId, erkhet);

      const { shop, tea, posId, token } = await setUp(orgId, kind !== 'no branch');

      await clientAs(orgId).erkhet.savePosConfig({ posId, account: '1401', location: '01' });
      erkhet.stock['1401'] = { '01': { [`T-${orgId}`]: 9 } };

      if (kind === 'no branch') ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 1 });

      if (kind === 'no store') ecommerce.install(orgId);

      if (kind === 'not approved') refusePlugin(orgId, 'ecommerce', 'READ_NOT_APPROVED');

      await expect(
        app.callPos(token, '/remainders', { productIds: [tea.id] }),
      ).resolves.toMatchObject({
        status: 200,
        json: { remainders: [{ productId: tea.id, remainder: 9 }] },
      });
    }
  });

  it('says the store is out of reach rather than answering Erkhet’s stock', async () => {
    const orgId = 'org-ss3';
    const { shop, tea, token } = await setUp(orgId);

    ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 4 });
    ecommerce.control.down = true;

    await expect(
      app.callPos(token, '/remainders', { productIds: [tea.id] }),
    ).resolves.toMatchObject({ status: 503 });
  });
});

describe('POS orders moving the store’s stock', () => {
  it('takes a paid order’s products off once, and puts a return back once', async () => {
    const orgId = 'org-ss4';
    const { shop, tea, bun, bag, token } = await setUp(orgId);
    const store = ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 5, [bun.id]: 1 });

    const order = paidOrder('o1', [
      { productId: tea.id, quantity: 2 },
      { productId: bun.id, quantity: 3 },
      { productId: tea.id, quantity: 1 },
      { productId: bag.id, quantity: 1, isPackage: true },
    ]);

    const pushed = await app.callPos(token, '/orders', { orders: [order] });

    const id = savedId(pushed);

    await expect(runMoves(orgId)).resolves.toEqual([204]);

    const [sold, ...more] = ecommerce.moves.filter((move) => move.orgId === orgId);

    expect(more).toEqual([]);
    expect(sold).toMatchObject({
      applied: true,
      branchId: shop.id,
      kind: 'sold',
      referenceId: id,
      referenceLabel: 'Demo Cafe · N-o1',
    });
    // One line per product, packages left out.
    expect(sold?.lines).toHaveLength(2);
    expect(new Map(sold?.lines.map((line) => [line.productId, line.quantity]))).toEqual(
      new Map([
        [tea.id, 3],
        [bun.id, 3],
      ]),
    );
    // The till sold more buns than the store had: it takes what there was.
    expect(Object.fromEntries(store.stock)).toEqual({ [tea.id]: 2, [bun.id]: 0 });

    // Core delivering the job again changes nothing.
    await runMoves(orgId);
    expect(ecommerce.moves.at(-1)).toMatchObject({ referenceId: id, applied: false });
    expect(Object.fromEntries(store.stock)).toEqual({ [tea.id]: 2, [bun.id]: 0 });

    await app.callPos(token, '/orders', { orders: [returned(order)] });
    await runMoves(orgId);

    expect(ecommerce.moves.filter((move) => move.applied && move.orgId === orgId)).toMatchObject([
      { kind: 'sold', referenceId: id },
      { kind: 'returned', referenceId: `${id}:return` },
    ]);
    expect(Object.fromEntries(store.stock)).toEqual({ [tea.id]: 5, [bun.id]: 3 });
  });

  it('retries while eCommerce is out of reach', async () => {
    const orgId = 'org-ss5';
    const { shop, tea, token } = await setUp(orgId);
    const store = ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 5 });

    await app.callPos(token, '/orders', {
      orders: [paidOrder('o1', [{ productId: tea.id, quantity: 2 }])],
    });

    ecommerce.control.down = true;
    await expect(runMoves(orgId)).resolves.toEqual([500]);
    expect(store.stock.get(tea.id)).toBe(5);

    ecommerce.control.down = false;
    await expect(runMoves(orgId)).resolves.toEqual([204]);
    expect(store.stock.get(tea.id)).toBe(3);
  });

  it('queues nothing for a POS without a branch', async () => {
    const orgId = 'org-ss6';
    const { shop, tea, token } = await setUp(orgId, false);

    ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 5 });
    await app.callPos(token, '/orders', {
      orders: [paidOrder('o1', [{ productId: tea.id, quantity: 2 }])],
    });

    await expect(runMoves(orgId)).resolves.toEqual([]);
  });

  it('skips quietly without eCommerce, its approval, or a store at the branch', async () => {
    for (const [orgId, kind] of [
      ['org-ss7a', 'not installed'],
      ['org-ss7b', 'not approved'],
      ['org-ss7c', 'no store'],
      ['org-ss7d', 'refused'],
    ] as const) {
      const { shop, tea, token } = await setUp(orgId);

      if (kind === 'not approved') refusePlugin(orgId, 'ecommerce', 'READ_NOT_APPROVED');

      if (kind === 'no store') ecommerce.install(orgId);

      if (kind === 'refused') {
        ecommerce.addStore(orgId, shop.id, 'Shop online', { [tea.id]: 5 });
        ecommerce.control.refuse = 403;
      }

      await app.callPos(token, '/orders', {
        orders: [paidOrder('o1', [{ productId: tea.id, quantity: 2 }])],
      });

      await expect(runMoves(orgId)).resolves.toEqual([204]);
      expect(ecommerce.moves.filter((move) => move.orgId === orgId && move.applied)).toEqual([]);
      ecommerce.control.refuse = null;
    }
  });
});
