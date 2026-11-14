import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  stagePlaces,
  type PlaceRule,
  type PrintRule,
  type ProductScope,
} from '#/db/schema/places.ts';
import { Id, Ids } from '#/modules/shared.ts';

const Scope = {
  categoryIds: Ids.default([]),
  excludeCategoryIds: Ids.default([]),
  excludeProductIds: Ids.default([]),
};

const Bound = z.number().min(0).nullable().default(null);

const Split = z.object(Scope) satisfies z.ZodType<ProductScope>;

const Place = z.object({
  ...Scope,
  branchId: Id.nullable().default(null),
  departmentId: Id.nullable().default(null),
  moreThanQuantity: Bound,
  lessThanQuantity: Bound,
  moreThanPrice: Bound,
  lessThanPrice: Bound,
  packages: z.enum(['less', 'at_least']).nullable().default(null),
}) satisfies z.ZodType<PlaceRule>;

const Print = z.object({
  headerText: z.string().max(2000).default(''),
  footerText: z.string().max(2000).default(''),
  groups: z
    .array(z.object({ branchId: Id.nullable(), departmentId: Id.nullable() }))
    .max(50)
    .default([]),
}) satisfies z.ZodType<PrintRule>;

/** A stage's product places; a missing part is off. */
export const StagePlacesInput = z.object({
  stageId: Id,
  packageField: z.string().trim().min(1).max(100).nullable().default(null),
  split: Split.nullable().default(null),
  places: z.array(Place).max(100).default([]),
  print: Print.nullable().default(null),
});

export const StagePlacesRow = createSelectSchema(stagePlaces, {
  split: Split.nullable(),
  places: z.array(Place),
  print: Print.nullable(),
}).omit({ orgId: true });

const SlipLine = z.object({
  id: z.string(),
  productId: z.string().nullable(),
  name: z.string(),
  unit: z.string().nullable(),
  quantity: z.number(),
  unitPrice: z.number(),
  amount: z.number(),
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
  currency: z.string(),
  amount: z.number(),
  lines: z.array(SlipLine),
});
