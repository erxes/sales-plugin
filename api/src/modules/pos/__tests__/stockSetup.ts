import { z } from 'zod';
import type { startApp } from '#/test/app.ts';
import { clientAs, unitIn } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { coreStock, setCoreStock } from '#/test/fake-stock.ts';

// A till's orders and an organisation selling from core's stock, for the POS stock tests.

type App = Awaited<ReturnType<typeof startApp>>;

const Saved = z.object({
  orders: z.array(z.object({ clientId: z.string(), id: z.string().optional() })),
});

const Taken = z.object({
  short: z.array(z.object({ productId: z.string(), remainder: z.number() })),
});

/** A line of `quantity` at `unitPrice`. */
export const line = (productId: string, quantity: number, unitPrice = 1_000) => ({
  productId,
  name: productId,
  quantity,
  unitPrice,
});

/** The till's order `id`: paid for its lines' amount, or unpaid. */
export const order = (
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

export const unpaid = (id: string, lines: ReturnType<typeof line>[]) =>
  order(id, lines, { paidAt: null, status: 'new', cashAmount: 0 });

/**
 * An organisation with a branch, tea (goods, 5 in stock), a cooked dish (a service), crisps (goods
 * in a category the POS sells without stock), and a POS there with `settings`.
 */
export const setUp = async (app: App, orgId: string, settings: Record<string, unknown> = {}) => {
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
