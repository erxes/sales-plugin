import {
  LoyaltyOwner,
  type PosEarnPreview,
  PosEarnPreviewAnswer,
  PosLoyaltyAccount,
} from '@sales/api/pos-client';
import type { z } from 'zod';
import { callSales } from '#/configs/cloud.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { previewOrder } from '#/orders/save.ts';
import { OrderInput } from '#/orders/shapes.ts';

// Loyalty is the sales API's, so these need the internet; offline the till shows none of it. Each
// is its own call, so a slow connection never holds up pricing the cart.

/** The buyer's loyalty account: each wallet's balance, tier, pending points and what expires soon. */
const account = tillProcedure
  .input(LoyaltyOwner)
  .output(PosLoyaltyAccount.shape.account)
  .handler(
    async ({ context: { till }, input }) =>
      (await callSales(till.token, '/loyalty/owner', PosLoyaltyAccount, input)).account,
  );

/**
 * What the cart earns its buyer under the POS's earning campaign, priced as saving it would; none
 * without a buyer.
 */
const earnPreview = tillProcedure
  .input(OrderInput)
  .output(PosEarnPreviewAnswer.shape.earn)
  .handler(async ({ context: { till }, input }) => {
    if (!input.buyerId) return null;

    const { lines, total } = await previewOrder(till, input);

    const body: z.input<typeof PosEarnPreview> = {
      ownerType: input.buyerType ?? 'customer',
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

export const loyaltyProcedures = { account, earnPreview };
