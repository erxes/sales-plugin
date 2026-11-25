import { z } from 'zod';
import { Id } from '#/modules/shared.ts';

// How a POS order was paid, given back and delivered, and a cash-up's parts, kept as JSON on
// `sales_pos_orders` and `sales_pos_covers` (pos.ts).

/** Money in the smallest unit. */
export const Amount = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

/** A payment the POS took besides cash and the card terminal. */
export const PaidAmount = z.object({
  type: z.string().trim().min(1).max(50),
  amount: Amount,
  info: z.record(z.string(), z.unknown()).optional(),
});

export type PaidAmount = z.infer<typeof PaidAmount>;

/** Where a delivery order goes, as the till took it. */
export const DeliveryInfo = z.object({
  address: z.string().trim().max(500).optional(),
  description: z.string().trim().max(2000).optional(),
  phone: z.string().trim().max(50).optional(),
  location: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .optional(),
});

export type DeliveryInfo = z.infer<typeof DeliveryInfo>;

export const ReturnInfo = z.object({
  cashAmount: Amount.default(0),
  paidAmounts: z.array(PaidAmount).max(30).default([]),
  returnedAt: z.iso.datetime(),
  returnedBy: Id.optional(),
  description: z.string().trim().max(2000).optional(),
});

/** Money that returns can take below zero: cash given back for a sale paid another way. */
const SignedAmount = z.int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

/**
 * A settlement the till asked a bank's card terminal for. It is kept before the terminal is
 * called, so one that never answered stays on record without a `response`.
 */
export const TerminalResult = z.object({
  id: z.string().trim().min(1).max(100),
  /** What the terminal answered, as it sent it. */
  response: z
    .string()
    .min(1)
    .max(512 * 1024)
    .optional(),
  createdAt: z.iso.datetime(),
});

export type TerminalResult = z.infer<typeof TerminalResult>;

/**
 * One payment type's part of a cash-up. The POS hub (pos/server) keeps and pushes this same
 * shape, so erxes shows what the cashier saw.
 */
export const CoverDetail = z.object({
  paidType: z.string().trim().min(1).max(50),
  /** What the cashier's orders took this way, less what returns gave back. */
  expected: SignedAmount.default(0),
  /** What the cashier counted. */
  counted: Amount.default(0),
  /** The cash counted: how many of each note. */
  paidSummary: z
    .array(
      z.object({
        kind: z.string().max(50),
        kindOfVal: z.number(),
        value: z.number(),
        amount: Amount,
      }),
    )
    .max(100)
    .default([]),
  /** The card terminal's settlements for this type, oldest first. */
  terminalResults: z.array(TerminalResult).max(100).default([]),
});

export type CoverDetail = z.infer<typeof CoverDetail>;
