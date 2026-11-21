import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  labels,
  pipelines,
  PROBABILITIES,
  STAGE_EXIT_RULES,
  stages,
  VISIBILITIES,
} from '#/db/schema/pipelines.ts';
import { paymentWallet } from '#/modules/loyalty/scores/pointPayments.ts';
import { Color, Id, Ids, Name } from '#/modules/shared.ts';

export const Pipeline = createSelectSchema(pipelines).omit({ orgId: true });
export const Stage = createSelectSchema(stages).omit({ orgId: true });
export const Label = createSelectSchema(labels).omit({ orgId: true });

/** A stage's own fields. No defaults here: an update changes only what it sends. */
const stageFields = {
  name: Name,
  probability: z.enum(PROBABILITIES),
  color: Color,
  visibility: z.enum(VISIBILITIES),
  memberIds: Ids,
  departmentIds: Ids,
  canMoveMemberIds: Ids,
  canEditMemberIds: Ids,
  /** Who may move a deal on from the stage; with `members`, only `exitMemberIds`. */
  exitRule: z.enum(STAGE_EXIT_RULES),
  exitMemberIds: Ids,
  code: z.string().trim().min(1).max(50).nullish(),
  age: z.int().min(0).max(3650).nullish(),
  defaultTick: z.boolean(),
};

export const StageInput = z.object({
  ...stageFields,
  /** An existing stage keeps its id; a new one has none. */
  id: Id.optional(),
  /** Without one, a new stage takes the colour of its place (`stageColor`). */
  color: Color.optional(),
  probability: stageFields.probability.default('10'),
  visibility: stageFields.visibility.default('public'),
  memberIds: Ids.default([]),
  departmentIds: Ids.default([]),
  canMoveMemberIds: Ids.default([]),
  canEditMemberIds: Ids.default([]),
  exitRule: stageFields.exitRule.default('anyone'),
  exitMemberIds: Ids.default([]),
  defaultTick: stageFields.defaultTick.default(false),
});

/** Only the fields sent change; at least one is sent. */
export const StageChanges = z
  .object(stageFields)
  .partial()
  .extend({ id: Id })
  .refine(
    ({ id: _id, ...fields }) => Object.values(fields).some((value) => value !== undefined),
    'Nothing to change',
  );

export type StageInput = z.infer<typeof StageInput>;

/**
 * A way to pay. A wallet's row pays with its points: the save gives it the wallet's key and,
 * untitled, the wallet's name (`walletPaymentRows`), so it needs neither.
 */
export const PaymentType = z
  .object({
    type: z.string().trim().max(50).default(''),
    title: z.string().trim().max(100).default(''),
    icon: z.string().trim().max(60).optional(),
    walletId: Id.nullish(),
    online: z.boolean().optional(),
    mustCustomer: z.boolean().optional(),
    notSplit: z.boolean().optional(),
    requireCode: z.boolean().optional(),
    skipEbarimt: z.boolean().optional(),
    /** Settings other plugins read, as 3.x kept them: `{ "preTax": true }` for a prepayment. */
    config: z.string().trim().max(1000).optional(),
  })
  .refine((payment) => Boolean(payment.walletId || payment.type), {
    message: 'Give the payment type a code',
    path: ['type'],
  })
  .refine((payment) => Boolean(payment.walletId || payment.title), {
    message: 'Give the payment type a title',
    path: ['title'],
  })
  .refine((payment) => Boolean(payment.walletId) || !paymentWallet(payment.type), {
    message: 'Codes starting with loyalty_ belong to wallets',
    path: ['type'],
  })
  .refine(
    (payment) => !(payment.online && payment.walletId),
    'A type pays online or with points, not both',
  );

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
  departmentIds: Ids.default([]),
  branchIds: Ids.default([]),
  bgColor: Color.nullish(),
  onlyOwnDeals: z.boolean().default(false),
  onlyTeamDeals: z.boolean().default(false),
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
