import type { Express } from 'express';
import { z } from 'zod';

// The stand-in sales API's stock: what core can sell, and the orders the hub took it for.

/**
 * Core's stock as the stand-in erxes takes it at `/pos-client/stock/take`: what it can sell of
 * each product (none named: plenty), and the orders the hub asked it to take for, and cancelled.
 */
export const coreStock: {
  available: Map<string, number>;
  taken: string[];
  cancelled: string[];
  /** Core out of reach: the take answers 503. */
  down: boolean;
} = { available: new Map(), taken: [], cancelled: [], down: false };

const Lines = z.array(z.object({ productId: z.string(), quantity: z.number() }));

/** `/pos-client/stock/take` and `/orders/cancel`, reading the orders the hub pushed. */
export const stockRoutes = (app: Express, pushed: () => { id: string; lines?: unknown }[]) => {
  app.post('/pos-client/stock/take', (req, res) => {
    if (coreStock.down) {
      res.status(503).json({ message: 'erxes stock could not be reached' });

      return;
    }

    const { id } = z.object({ id: z.string() }).parse(req.body);
    const order = pushed().findLast((one) => one.id === id);
    const lines = Lines.parse(order?.lines ?? []);

    const short = lines.flatMap(({ productId, quantity }) => {
      const remainder = coreStock.available.get(productId);

      return remainder !== undefined && remainder < quantity ? [{ productId, remainder }] : [];
    });

    if (!short.length) {
      coreStock.taken.push(id);

      for (const { productId, quantity } of lines) {
        const remainder = coreStock.available.get(productId);

        if (remainder !== undefined) coreStock.available.set(productId, remainder - quantity);
      }
    }

    res.json({ short });
  });

  app.post('/pos-client/orders/cancel', (req, res) => {
    const { id } = z.object({ id: z.string() }).parse(req.body);

    coreStock.cancelled.push(id);
    res.json({ clientId: id });
  });
};
