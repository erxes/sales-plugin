import type { InferRouterInputs, InferRouterOutputs, RouterClient } from '@orpc/server';
import { authProcedures } from '#/auth/auth.ts';
import { buyerProcedures } from '#/buyers/buyers.ts';
import { configProcedures } from '#/configs/configs.ts';
import { coverProcedures } from '#/covers/covers.ts';
import { receiptProcedures } from '#/ebarimt/receipts.ts';
import { invoiceProcedures } from '#/invoices/procedures.ts';
import { logProcedures } from '#/logs/logs.ts';
import { loyaltyProcedures } from '#/loyalty/loyalty.ts';
import { orderProcedures } from '#/orders/orders.ts';
import { pricingProcedures } from '#/pricing/pricing.ts';
import { remainderProcedures } from '#/remainders/procedures.ts';
import { reportProcedures } from '#/report/report.ts';
import { syncProcedures } from '#/sync/sync.ts';

/** What the till's pages call on the hub. */
export const router = {
  configs: configProcedures,
  auth: authProcedures,
  buyers: buyerProcedures,
  loyalty: loyaltyProcedures,
  logs: logProcedures,
  orders: orderProcedures,
  pricing: pricingProcedures,
  covers: coverProcedures,
  receipts: receiptProcedures,
  invoices: invoiceProcedures,
  remainders: remainderProcedures,
  report: reportProcedures,
  sync: syncProcedures,
};

export type Client = RouterClient<typeof router>;

/** What each procedure answers and takes, for the till's types. */
export type Outputs = InferRouterOutputs<typeof router>;

export type Inputs = InferRouterInputs<typeof router>;
