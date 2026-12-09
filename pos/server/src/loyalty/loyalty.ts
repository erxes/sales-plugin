import {
  LoyaltyOwner,
  type PosEarnPreview,
  PosEarnPreviewAnswer,
  PosLoyaltyAccount,
  PosSpendLimitAnswer,
} from '@sales/api/pos-client';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { db } from '#/db/client.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { orderDetail } from '#/orders/queries.ts';
import { previewOrder } from '#/orders/save.ts';
import { OrderId, OrderInput, PaidAmount } from '#/orders/shapes.ts';
import { pointsLimit } from './points.ts';

// Loyalty is the sales API's, so these need the internet; offline the till shows none of it. Each
// is its own call, so a slow connection never holds up pricing the cart.

/** The buyer's points in each of erxes' programmes: balance, tier and what expires next. */
const points = tillProcedure
  .input(LoyaltyOwner)
  .output(PosLoyaltyAccount)
  .handler(({ context: { till }, input }) =>
    callSales(till.token, '/loyalty/owner', PosLoyaltyAccount, input),
  );

/**
 * What the cart earns its buyer under the POS's earning campaign, priced as saving it would; none
 * without a customer or company buying.
 */
const earnPreview = tillProcedure
  .input(OrderInput)
  .output(PosEarnPreviewAnswer.shape.earn)
  .handler(async ({ context: { till }, input }) => {
    const ownerType = input.buyerType ?? 'customer';

    if (!input.buyerId || ownerType === 'user') return null;

    const { lines, total } = await previewOrder(till, input);

    const body: z.input<typeof PosEarnPreview> = {
      ownerType,
      ownerId: input.buyerId,
      lines: lines.map(({ productId, quantity, unitPrice, discount }) => ({
        productId,
        quantity,
        unitPrice,
        discount,
      })),
      totalAmount: total,
      orderClientId: input.id,
    };

    return (await callSales(till.token, '/loyalty/earn-preview', PosEarnPreviewAnswer, body)).earn;
  });

/** How much more of the open order a points payment type may pay, and the buyer's balance in it. */
const spendLimit = tillProcedure
  .input(OrderId.extend({ type: PaidAmount.shape.type }))
  .output(PosSpendLimitAnswer)
  .handler(async ({ context: { till }, input }) =>
    pointsLimit(till, await orderDetail(db, till.posId, input.id), input.type),
  );

export const loyaltyProcedures = { points, earnPreview, spendLimit };
