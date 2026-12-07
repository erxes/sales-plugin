import { z } from 'zod';
import type { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { givePoints } from '#/test/fake-loyalty-reads.ts';
import { customerIn, ownerOf } from '../../__tests__/helpers.ts';

// A POS whose till takes a wallet's points, for the tests of a till's sale paid with points.

type App = Awaited<ReturnType<typeof startApp>>;

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/** A request the API refused, with why. */
const Refused = z.object({
  status: z.union([z.literal(400), z.literal(409)]),
  json: z.object({ message: z.string() }),
});

/** A till taking `wallet`'s points; the customer holds 50 of them. */
export const tillWith = async (
  app: App,
  orgId: string,
  wallet: { id: string },
  adminIds: string[] = [],
) => {
  const client = clientAs(orgId);
  const customer = customerIn(orgId);

  givePoints(orgId, ownerOf(customer), wallet.id, 50);

  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });

  const {
    id: posId,
    token,
    paymentTypes,
  } = await client.pos.create({
    name: 'Till',
    adminIds,
    paymentTypes: [{ type: 'card', title: 'Card' }, { walletId: wallet.id }],
  });

  const points = paymentTypes.find((row) => row.walletId)?.type ?? '';

  /** A paid sale of two teas, `paid` of it with points and the rest in cash. */
  const order = (id: string, paid: number) => ({
    id,
    number: `N-${id}`,
    createdAt: '2026-11-14T02:00:00Z',
    paidAt: '2026-11-14T02:05:00Z',
    status: 'complete',
    cashAmount: 10_000 - paid,
    paidAmounts: [{ type: points, amount: paid }],
    buyerType: 'customer',
    buyerId: customer.id,
    lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
  });

  const push = async (...orders: unknown[]) =>
    Saved.parse((await app.callPos(token, '/orders', { orders })).json).orders;

  const sale = { ...ownerOf(customer), paymentType: points, totalAmount: 10_000 };

  /** The till takes the points of `amount` paid for its order `orderClientId`. */
  const take = (orderClientId: string, amount: number) =>
    app.callPos(token, '/loyalty/spend', { ...sale, orderClientId, amount });

  const refusal = async (orderClientId: string, amount: number) =>
    Refused.parse(await take(orderClientId, amount)).json.message;

  return { client, customer, posId, token, sale, order, push, take, refusal };
};
