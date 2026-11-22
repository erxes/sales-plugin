import { bearerOf } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import express, { type NextFunction, type Request, type Response } from 'express';
import { logger } from '#/logger.ts';
import { checkPosCoupon, PosCouponCheck } from '#/modules/loyalty/coupons/pos.ts';
import { Owner } from '#/modules/loyalty/schemas.ts';
import {
  posOwnerSummary,
  posSpendLimit,
  PosSpendLimit,
} from '#/modules/loyalty/scores/posClient.ts';
import { z } from 'zod';
import { PosCheck, posCheck, PosScheduleQuery, posScheduleStatus } from '#/modules/pricing/pos.ts';
import { posOfToken } from '../tokens.ts';
import { clientConfig, type PosRef } from './config.ts';
import type { ClientConfig } from './contract.ts';
import { PushCover, PushOrders } from './schemas.ts';
import { saveCover, saveOrders } from './sync.ts';

// The POS client app's routes, mounted at /pos-client. It signs each request
// with its POS's token (`Authorization: Bearer pos_…`, from pos.create or
// pos.issueClientToken); the token says which organisation and POS it is.

type Handler = (req: Request, res: Response, pos: PosRef) => Promise<void>;

const signedIn =
  (handler: Handler) =>
  async (req: Request, res: Response): Promise<void> => {
    const token = bearerOf(req.headers.authorization);
    const pos = token ? await posOfToken(token) : null;

    if (!pos) {
      res.status(401).json({ message: 'Unknown POS token: set the POS up again in erxes' });

      return;
    }

    await handler(req, res, pos);
  };

/** The parsed body, or a 400 with what is wrong and undefined. */
const bodyOf = <T extends z.ZodType>(schema: T, req: Request, res: Response) => {
  const parsed = schema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ message: z.prettifyError(parsed.error) });

    return undefined;
  }

  return parsed.data;
};

export const posClientRoutes = () => {
  const router = express.Router();

  router.use(express.json({ limit: '5mb' }));

  /** Settings, menu with core's products, and tables. */
  router.get(
    '/config',
    signedIn(async (_req, res, pos) => {
      const config: z.input<typeof ClientConfig> = await clientConfig(pos);

      res.json(config);
    }),
  );

  /** Orders taken or changed on the till; each answers with its id or why it was refused. */
  router.post(
    '/orders',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(PushOrders, req, res);

      if (body) res.json({ orders: await saveOrders(pos, body.orders) });
    }),
  );

  /** What a loyalty coupon takes off the order, or why it can't be used. */
  router.post(
    '/coupons/check',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(PosCouponCheck, req, res);

      if (body) res.json(await checkPosCoupon(pos, body));
    }),
  );

  /** What pricing plans give the order's lines now, beyond the POS base plans in its prices. */
  router.post(
    '/pricing',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(PosCheck, req, res);

      if (body) res.json({ lines: await posCheck(pos.orgId, pos.posId, body) });
    }),
  );

  /** The scheduled plans for these products, and when each opens or closes. */
  router.post(
    '/pricing/schedule',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(PosScheduleQuery, req, res);

      if (body) res.json({ plans: await posScheduleStatus(pos.orgId, pos.posId, body) });
    }),
  );

  /** The buyer's loyalty account: balances, pending points, tiers and what expires soon. */
  router.post(
    '/loyalty/owner',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(Owner, req, res);

      if (body) res.json(await posOwnerSummary(pos, body));
    }),
  );

  /** How much of the order a points payment type may pay. */
  router.post(
    '/loyalty/spend-limit',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(PosSpendLimit, req, res);

      if (body) res.json(await posSpendLimit(pos, body));
    }),
  );

  /** A cash-up the cashier confirmed. */
  router.post(
    '/covers',
    signedIn(async (req, res, pos) => {
      const body = bodyOf(PushCover, req, res);

      if (body) res.json(await saveCover(pos, body));
    }),
  );

  // Core unreachable or the POS gone: say so; anything else is logged.
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ORPCError && error.status < 500) {
      res.status(error.status).json({ message: error.message });

      return;
    }

    if (!(error instanceof ORPCError)) logger.error({ err: error }, 'POS client request failed');

    res
      .status(error instanceof ORPCError ? error.status : 500)
      .json({ message: error instanceof ORPCError ? error.message : 'Something went wrong' });
  });

  return router;
};
