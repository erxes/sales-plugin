import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PlaceRule, PrintRule, ProductScope, stagePlaces } from '#/db/schema/places.ts';
import { Money } from '#/modules/deals/schemas.ts';
import { Id, Quantity } from '#/modules/shared.ts';

/** Whether a value can be above `above` and below `below` at once. */
const leavesRoom = (above: number | null, below: number | null) =>
  above === null || below === null || above < below;

/** A rule as a member sets it: it names where lines go, and each range leaves room for a value. */
const PlaceRuleInput = PlaceRule.refine((rule) => rule.branchId || rule.departmentId, {
  message: 'Pick a branch or a department',
  path: ['branchId'],
})
  .refine((rule) => leavesRoom(rule.moreThanQuantity, rule.lessThanQuantity), {
    message: 'Make it more than the lowest quantity',
    path: ['lessThanQuantity'],
  })
  .refine((rule) => leavesRoom(rule.moreThanPrice, rule.lessThanPrice), {
    message: 'Make it more than the lowest unit price',
    path: ['lessThanPrice'],
  });

/** What a stage does to a deal's lines; a missing part is off. */
const StageRulesInput = z.object({
  packageField: z.string().trim().min(1).max(100).nullable().default(null),
  split: ProductScope.nullable().default(null),
  places: z.array(PlaceRuleInput).max(100).default([]),
});

/** A stage's product places; a missing part is off. */
export const StagePlacesInput = StageRulesInput.extend({
  stageId: Id,
  print: PrintRule.nullable().default(null),
});

export const StagePlacesRow = createSelectSchema(stagePlaces, {
  split: ProductScope.nullable(),
  places: z.array(PlaceRule),
  print: PrintRule.nullable(),
}).omit({ orgId: true });

/** A stage's rules as they are being set up, and lines to try them on. */
export const PlacesPreviewInput = StageRulesInput.extend({
  lines: z
    .array(
      z.object({
        productId: Id,
        quantity: Quantity(1_000_000_000),
        /** In the product's currency's smallest unit; the product's price when left out. */
        unitPrice: Money.optional(),
      }),
    )
    .min(1)
    .max(20),
});

/** One line once the stage has run: a whole line, or its whole packages or loose units. */
export const PlacedLine = z.object({
  /** The line tried, by its position in `lines`. */
  line: z.int(),
  productId: z.string(),
  name: z.string(),
  quantity: z.number(),
  /** The line's whole packages or its loose units, once split; null: the whole line. */
  part: z.enum(['whole', 'loose']).nullable(),
  unitPrice: z.number(),
  currency: z.string(),
  /** The rule that placed it, by its position in `places`; null when none matched. */
  rule: z.int().nullable(),
  branchId: z.string().nullable(),
  departmentId: z.string().nullable(),
});

const SlipLine = z.object({
  id: z.string(),
  productId: z.string().nullable(),
  /** The product's code in core; null for a typed-in line, or a product without one. */
  code: z.string().nullable(),
  name: z.string(),
  unit: z.string().nullable(),
  quantity: z.number(),
  unitPrice: z.number(),
  amount: z.number(),
  /** The line's currency, which `unitPrice` and `amount` are in. */
  currency: z.string(),
});

/** What a branch and department prepare or hand over for a deal. */
export const Slip = z.object({
  branchId: z.string().nullable(),
  branchName: z.string().nullable(),
  departmentId: z.string().nullable(),
  departmentName: z.string().nullable(),
  dealName: z.string(),
  dealNumber: z.string().nullable(),
  /** When the deal entered the stage that prints the slip. */
  enteredAt: z.date(),
  /** The buyer: the deal's company, else its customer. */
  customerName: z.string().nullable(),
  /** The company's code (its registration number), or the customer's. */
  customerCode: z.string().nullable(),
  headerText: z.string(),
  footerText: z.string(),
  /** The deal's currency, which `amount` is in. */
  currency: z.string(),
  /** The lines' `baseAmount` added up. */
  amount: z.number(),
  lines: z.array(SlipLine),
});
