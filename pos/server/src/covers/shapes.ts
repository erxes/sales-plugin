import { z } from 'zod';
import { Amount } from '#/orders/shapes.ts';

/** What a cashier counted of one payment type: the cash notes, or the terminal's total. */
export const CoverDetail = z.object({
  paidType: z.string().trim().min(1).max(50),
  /** The notes and coins counted: how many of each value. */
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
  /** What the orders say was paid this way. */
  expected: Amount.default(0),
  /** What the cashier counted. */
  counted: Amount.default(0),
});

export type CoverDetail = z.infer<typeof CoverDetail>;

export const CoverInput = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  beginAt: z.coerce.date(),
  endAt: z.coerce.date(),
  description: z.string().trim().max(2000).nullish(),
  details: z.array(CoverDetail).max(50).default([]),
});
