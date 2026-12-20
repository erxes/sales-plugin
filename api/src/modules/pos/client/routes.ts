import { bearerOf } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import express, { type NextFunction, type Request, type Response } from 'express';
import { logger } from '#/logger.ts';
import { checkPosCoupon } from '#/modules/loyalty/coupons/pos.ts';
import { PosCouponCheck } from '#/modules/loyalty/coupons/schemas.ts';
import { PointOwner } from '#/modules/loyalty/schemas.ts';
import {
  posEarnPreview,
  posOwnerSummary,
  posSpendCheck,
  posSpendLimit,
} from '#/modules/loyalty/scores/posClient.ts';
import { PosEarnPreview, PosSpendCheck, PosSpendLimit } from '#/modules/loyalty/scores/schemas.ts';
import {
  buyerVouchers,
  checkPosVouchers,
  PosVoucherCheck,
  PosVoucherQuery,
} from '#/modules/loyalty/vouchers/pos.ts';
import { z } from 'zod';
import { posCheck, posScheduleStatus } from '#/modules/pricing/pos.ts';
import { PosCheck, PosScheduleQuery } from '#/modules/pricing/posSchemas.ts';
import { posOfToken } from '../tokens.ts';
import { createBuyer, findBuyerCompany, searchBuyers } from './buyers.ts';
import { clientConfig, pingCore, type PosRef } from './config.ts';
import type {
  CancelledOrder,
  ClientConfig,
  ConfigRevision,
  PosPing,
  PosRemainders,
  PosStockTaken,
  ReopenedCovers,
} from './contract.ts';
import { configRevision } from './revision.ts';
import {
  CancelOrder,
  PosBuyerCreate,
  PosBuyerSearch,
  PosRemainderQuery,
  PosStockTake,
  PushCover,
  PushOrders,
  ReopenedAck,
  TillInvoiceCreate,
  TillInvoiceRef,
} from './schemas.ts';
import { cancelTillInvoice, checkTillInvoice, createTillInvoice } from './invoices.ts';
import { CompanyLookup } from '#/modules/ebarimt/schemas.ts';
import { takeTillStock, tillRemainders } from './stock.ts';
import { cancelOrder, reopenedCovers, saveCover, saveOrders, settleReopened } from './sync.ts';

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

/** A POST route the till signs: its body parsed with `schema`, answered with `answer`'s JSON. */
const post = <T extends z.ZodType>(
  router: express.Router,
  path: string,
  schema: T,
  answer: (pos: PosRef, body: z.infer<T>) => Promise<unknown>,
) =>
  router.post(
    path,
    signedIn(async (req, res, pos) => {
      const body = bodyOf(schema, req, res);

      if (body) res.json(await answer(pos, body));
    }),
  );

/** What the till asks before it sells: vouchers, coupons, pricing plans and loyalty points. */
const offerRoutes = (router: express.Router) => {
  /** The buyer's vouchers: which discount ones the order can pick, and the bonus units left. */
  post(router, '/vouchers/buyer', PosVoucherQuery, buyerVouchers);

  /** What the picked voucher and the buyer's bonus vouchers take off the order, or why not. */
  post(router, '/vouchers/check', PosVoucherCheck, checkPosVouchers);

  /** What a loyalty coupon takes off the order, or why it can't be used. */
  post(router, '/coupons/check', PosCouponCheck, checkPosCoupon);

  /** What pricing plans give the order's lines now, beyond the POS base plans in its prices. */
  post(router, '/pricing', PosCheck, async (pos, body) => ({
    lines: await posCheck(pos.orgId, pos.posId, body),
  }));

  /** The scheduled plans for these products, and when each opens or closes. */
  post(router, '/pricing/schedule', PosScheduleQuery, async (pos, body) => ({
    plans: await posScheduleStatus(pos.orgId, pos.posId, body),
  }));

  /** The buyer's points in each of core's programmes for sales: balances, tiers, what expires next. */
  post(router, '/loyalty/owner', PointOwner, posOwnerSummary);

  /** How much of the order a points payment type may pay. */
  post(router, '/loyalty/spend-limit', PosSpendLimit, posSpendLimit);

  /** Whether the order may pay this much with a points payment type: the points it costs, or why not. */
  post(router, '/loyalty/spend-check', PosSpendCheck, posSpendCheck);

  /** What the sale earns its buyer under the POS's earning campaign, before it is pushed. */
  post(router, '/loyalty/earn-preview', PosEarnPreview, posEarnPreview);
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

  /** The config's revision now: the hub pulls the config again when it moved. */
  router.get(
    '/config/revision',
    signedIn(async (_req, res, pos) => {
      const answer: z.input<typeof ConfigRevision> = await configRevision(pos);

      res.json(answer);
    }),
  );

  /** Whether erxes can serve the till now; a 503 while core doesn't answer. */
  router.get(
    '/ping',
    signedIn(async (_req, res, pos) => {
      const answer: z.input<typeof PosPing> = await pingCore(pos);

      res.json(answer);
    }),
  );

  /** Orders taken or changed on the till; each answers with its id or why it was refused. */
  post(router, '/orders', PushOrders, async (pos, body) => ({
    orders: await saveOrders(pos, body.orders),
  }));

  /** An order the till cancelled before it was paid: it goes, with its vouchers and stock. */
  post(
    router,
    '/orders/cancel',
    CancelOrder,
    (pos, body): Promise<z.input<typeof CancelledOrder>> => cancelOrder(pos, body),
  );

  offerRoutes(router);

  /** Core's customers or companies matching the till's search. */
  post(router, '/buyers/search', PosBuyerSearch, async (pos, body) => ({
    buyers: await searchBuyers(pos, body),
  }));

  /** A customer the cashier adds, or the one core has with that phone or email. */
  post(router, '/buyers', PosBuyerCreate, createBuyer);

  /** The company a receipt is made out to, by its registration or tax number. */
  post(router, '/companies/find', CompanyLookup, findBuyerCompany);

  /** What the till can sell of these products: core's stock at the POS's place, or Erkhet's. */
  post(
    router,
    '/remainders',
    PosRemainderQuery,
    async (pos, body): Promise<z.input<typeof PosRemainders>> => ({
      remainders: await tillRemainders(pos, body.productIds),
    }),
  );

  /** The till closes an order: core takes its goods when the POS checks stock, or says what is short. */
  post(router, '/stock/take', PosStockTake, (pos, body): Promise<z.input<typeof PosStockTaken>> =>
    takeTillStock(pos, body),
  );

  /** An online payment: core's invoice for the till's unpaid order, through one of its gateways. */
  post(router, '/invoices', TillInvoiceCreate, createTillInvoice);

  /** The invoice as core has it now: the till asks until it is paid. */
  post(router, '/invoices/check', TillInvoiceRef, checkTillInvoice);

  /** The cashier backed out: the waiting invoice is cancelled. */
  post(router, '/invoices/cancel', TillInvoiceRef, cancelTillInvoice);

  /** A cash-up the cashier confirmed. */
  post(router, '/covers', PushCover, saveCover);

  /** The cash-ups the office sent back, for the hub to open again. */
  router.get(
    '/covers/reopened',
    signedIn(async (_req, res, pos) => {
      const sentBack: z.input<typeof ReopenedCovers> = await reopenedCovers(pos);

      res.json(sentBack);
    }),
  );

  /** The ones the hub has opened again. */
  post(router, '/covers/reopened', ReopenedAck, settleReopened);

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
