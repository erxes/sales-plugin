import { PosSchedule, type PosScheduleQuery } from '@sales/api/pos-client';
import { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { BUYER_TYPES } from '#/db/schema.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { orderStart } from '#/orders/pricing.ts';

const Id = z.string().trim().min(1).max(100);

const ScheduleInput = z.object({
  productIds: z.array(Id).min(1).max(500),
  buyerType: z.enum(BUYER_TYPES).nullish(),
  buyerId: Id.nullish(),
  /** The open order, whose start a plan's schedule may read. */
  orderId: Id.optional(),
});

/**
 * The scheduled pricing plans for the cart's products and where each stands now, for the till to
 * say why a line is or is not discounted, and when that changes. Online only.
 */
const schedule = tillProcedure
  .input(ScheduleInput)
  .output(PosSchedule.shape.plans)
  .handler(async ({ context: { till }, input }) => {
    const body: z.input<typeof PosScheduleQuery> = {
      productIds: input.productIds,
      customer: input.buyerId
        ? { type: input.buyerType ?? 'customer', id: input.buyerId }
        : undefined,
      orderCreatedAt: await orderStart(till.posId, input.orderId),
    };

    return (await callSales(till.token, '/pricing/schedule', PosSchedule, body)).plans;
  });

export const pricingProcedures = { schedule };
