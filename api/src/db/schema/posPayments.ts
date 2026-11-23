import { z } from 'zod';
import { Id } from '#/modules/shared.ts';

// How a POS order was paid and given back, and a cash-up's parts, kept as JSON on `sales_pos_orders`
// and `sales_pos_covers` (pos.ts).

/** Money in the smallest unit. */
export const Amount = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

/** A payment the POS took besides cash and the card terminal. */
export const PaidAmount = z.object({
  type: z.string().trim().min(1).max(50),
  amount: Amount,
  info: z.record(z.string(), z.unknown()).optional(),
});

export type PaidAmount = z.infer<typeof PaidAmount>;

export const ReturnInfo = z.object({
  cashAmount: Amount.default(0),
  paidAmounts: z.array(PaidAmount).max(30).default([]),
  returnedAt: z.iso.datetime(),
  returnedBy: Id.optional(),
  description: z.string().trim().max(2000).optional(),
});

/** One payment kind's part of a cash-up. */
export const CoverDetail = z.object({
  paidType: z.string().trim().min(1).max(50),
  paidSummary: z
    .array(
      z.object({
        kind: z.string().max(50),
        kindOfVal: z.number(),
        value: z.number(),
        amount: z.number(),
      }),
    )
    .max(100)
    .default([]),
  paidDetail: z.record(z.string(), z.unknown()).optional(),
  terminalResults: z
    .array(
      z.object({
        id: z.string().max(100),
        bank: z.string().max(100),
        response: z.string().max(10_000).optional(),
        createdAt: z.iso.datetime(),
      }),
    )
    .max(500)
    .optional(),
});
