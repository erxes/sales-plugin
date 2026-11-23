import { z } from 'zod';
import type { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { PosBuyerVouchers, PosVoucherTakes } from '../pos.ts';
import type { Client } from './helpers.ts';

// What the POS voucher tests share: a till signed in with its token, its products, and its
// calls: the voucher routes, order pushes and cancels, as the POS client makes them.

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

const Refused = z.object({ message: z.string() });

type App = Awaited<ReturnType<typeof startApp>>;

/** A line of `quantity` of the product at its price; `discount` is what the till took off. */
export const lineOf = (
  product: { id: string; name: string; price?: number | null },
  quantity: number,
  discount = 0,
) => ({
  productId: product.id,
  name: product.name,
  quantity,
  unitPrice: product.price ?? 0,
  discount,
});

type Line = ReturnType<typeof lineOf>;

/** An open order of the customer's, on the till's clock of 14 November. */
export const orderOf = (
  id: string,
  buyerId: string | null,
  lines: Line[],
  fields: Record<string, unknown> = {},
) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-14T02:00:00Z',
  buyerType: buyerId ? 'customer' : null,
  buyerId,
  lines,
  ...fields,
});

/** What the lines come to once their discounts are off. */
const totalOf = (lines: Line[]) =>
  lines.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0);

/** The fields that pay the order in cash for what its lines come to. */
export const paidFor = (lines: Line[]) => ({
  status: 'complete',
  paidAt: '2026-11-14T02:05:00Z',
  cashAmount: totalOf(lines),
});

/** The fields that return the paid order, its cash going back. */
export const returnedFor = (lines: Line[]) => ({
  status: 'return',
  returnInfo: { cashAmount: totalOf(lines), returnedAt: '2026-11-14T03:00:00Z' },
});

/** A till of a new POS taking vouchers (or not), selling tea in a hot drinks category and coffee. */
export const tillOf = async (
  app: App,
  orgId: string,
  {
    acceptVouchers = true,
    client = clientAs(orgId),
  }: { acceptVouchers?: boolean; client?: Client } = {},
) => {
  const hot = await addCategory(orgId, 'Hot drinks');
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000, categoryId: hot.id });
  const coffee = await addProduct(orgId, { name: 'Coffee', price: 4_000 });
  const { id: posId, token } = await client.pos.create({ name: 'Till', acceptVouchers });

  const call = (path: string, body?: unknown) => app.callPos(token, path, body);

  return {
    client,
    posId,
    hot,
    tea,
    coffee,
    call,
    /** What the till's orders came back with: each one's id here, or why it was refused. */
    push: async (...orders: unknown[]) =>
      Saved.parse((await call('/orders', { orders })).json).orders,
    /** The buyer's vouchers as the till lists them. */
    vouchers: async (body: Record<string, unknown>) =>
      PosBuyerVouchers.parse((await call('/vouchers/buyer', body)).json),
    /** What the vouchers take off the order, as the till checks them. */
    check: async (body: Record<string, unknown>) =>
      PosVoucherTakes.parse((await call('/vouchers/check', body)).json),
    /** Why the till's check was refused: its status and message. */
    refused: async (path: string, body: unknown) => {
      const { status, json } = await call(path, body);

      return { status, message: Refused.parse(json).message };
    },
  };
};
