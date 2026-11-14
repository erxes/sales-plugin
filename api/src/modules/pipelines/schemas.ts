import { z } from 'zod';
import { PROBABILITIES, VISIBILITIES } from '#/db/schema/pipelines.ts';
import { Color, Id, Ids, Name } from '#/modules/shared.ts';

export const StageInput = z.object({
  /** An existing stage keeps its id; a new one has none. */
  id: Id.optional(),
  name: Name,
  probability: z.enum(PROBABILITIES).default('10'),
  visibility: z.enum(VISIBILITIES).default('public'),
  memberIds: Ids.default([]),
  canMoveMemberIds: Ids.default([]),
  canEditMemberIds: Ids.default([]),
  code: z.string().trim().min(1).max(50).nullish(),
  age: z.int().min(0).max(3650).nullish(),
  defaultTick: z.boolean().default(false),
});

export type StageInput = z.infer<typeof StageInput>;

export const PaymentType = z.object({
  type: z.string().trim().min(1).max(50),
  title: z.string().trim().min(1).max(100),
  icon: z.string().trim().max(60).optional(),
});

/** `{year}`, `{month}` and `{day}` and fixed text: `INV-{year}{month}-` → INV-202611-0042. */
const NumberFormat = z
  .string()
  .trim()
  .max(60)
  .regex(
    /^([A-Za-z0-9 _./-]|\{(year|month|day)\})*$/,
    'letters, digits and {year}, {month}, {day}',
  );

export const PipelineFields = z.object({
  name: Name,
  visibility: z.enum(VISIBILITIES).default('public'),
  memberIds: Ids.default([]),
  bgColor: Color.nullish(),
  onlyOwnDeals: z.boolean().default(false),
  seeAllUserIds: Ids.default([]),
  numberFormat: NumberFormat.nullish(),
  numberSize: z.int().min(0).max(12).default(0),
  productCategoryIds: Ids.default([]),
  excludeCategoryIds: Ids.default([]),
  productIds: Ids.default([]),
  excludeProductIds: Ids.default([]),
  paymentTypes: z.array(PaymentType).max(30).default([]),
});

export const PipelineInput = PipelineFields.extend({
  stages: z.array(StageInput).max(50).default([]),
});
