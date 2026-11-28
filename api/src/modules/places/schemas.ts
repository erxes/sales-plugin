import { DataExtensionFieldKey } from '@erxes/core-contract';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PlaceRule, PrintRule, ProductScope, stagePlaces } from '#/db/schema/places.ts';
import { Id } from '#/modules/shared.ts';

/** A stage's product places; a missing part is off. */
export const StagePlacesInput = z.object({
  stageId: Id,
  /** The key of core's product field that holds the package size. */
  packageField: DataExtensionFieldKey.nullable().default(null),
  split: ProductScope.nullable().default(null),
  places: z.array(PlaceRule).max(100).default([]),
  print: PrintRule.nullable().default(null),
});

export const StagePlacesRow = createSelectSchema(stagePlaces, {
  split: ProductScope.nullable(),
  places: z.array(PlaceRule),
  print: PrintRule.nullable(),
}).omit({ orgId: true });

const SlipLine = z.object({
  id: z.string(),
  productId: z.string().nullable(),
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
  customerName: z.string().nullable(),
  headerText: z.string(),
  footerText: z.string(),
  /** The deal's currency, which `amount` is in. */
  currency: z.string(),
  /** The lines' `baseAmount` added up. */
  amount: z.number(),
  lines: z.array(SlipLine),
});
