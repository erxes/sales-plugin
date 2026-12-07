import type { Express } from 'express';
import { z } from 'zod';
import { ACCOUNT } from './salesApiOffers.ts';

// The stand-in sales API's spending: the buyer pays with the points `ACCOUNT` holds.

/** The POS's points payment type: its wallet's key, and what a point pays (100₮). */
export const POINTS = { type: 'loyalty_wallet-1', walletId: 'wallet-1', pointValue: 10_000 };

const SpendQuery = z.object({
  ownerId: z.string(),
  paymentType: z.string(),
  totalAmount: z.number(),
  orderClientId: z.string().optional(),
  amount: z.number().optional(),
});

/**
 * What the hub took with `/pos-client/loyalty/spend`, in order; `down` drops the spending routes'
 * connections, as with no internet. Tests change it.
 */
export const spending: { takes: z.infer<typeof SpendQuery>[]; down: boolean } = {
  takes: [],
  down: false,
};

/** Registers the spending routes; `buyerId` is the customer with points, and no one else has any. */
export const pointsRoutes = (app: Express, buyerId: string) => {
  const route = (
    path: string,
    answer: (
      query: z.infer<typeof SpendQuery>,
      balance: number,
    ) => { status: number; body: unknown },
  ) =>
    app.post(path, (req, res) => {
      if (spending.down) {
        req.socket.destroy();

        return;
      }

      const query = SpendQuery.parse(req.body);

      if (query.paymentType !== POINTS.type) {
        res
          .status(400)
          .json({ message: `${query.paymentType} is not a points payment of this POS` });

        return;
      }

      const balance = query.ownerId === buyerId ? (ACCOUNT.balances[0]?.balance ?? 0) : 0;
      const { status, body } = answer(query, balance);

      res.status(status).json(body);
    });

  route('/pos-client/loyalty/spend-limit', (_query, balance) => ({
    status: 200,
    body: {
      walletName: 'Points',
      balance,
      pointValue: POINTS.pointValue,
      maxAmount: balance * POINTS.pointValue,
      step: null,
      blocked: balance ? null : 'empty',
    },
  }));

  route('/pos-client/loyalty/spend', (query, balance) => {
    const points = (query.amount ?? 0) / POINTS.pointValue;

    if (points <= balance) spending.takes.push(query);

    return points > balance
      ? {
          status: 409,
          body: {
            message: `Not enough points: ${String(balance)} available, ${String(points)} needed`,
          },
        }
      : { status: 200, body: { points } };
  });
};
