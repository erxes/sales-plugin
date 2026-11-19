import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  EARN_ROW_KINDS,
  EARN_VALUE_TYPES,
  type EarnRow,
  loyaltyScoreCampaigns,
  type ProductScope,
  PURCHASE_SOURCES,
  SCORE_CAMPAIGN_STATUSES,
  type SpendRules,
} from '#/db/schema/scores.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';
import type { EarnRowInput } from './earnTable.ts';

const Amount = z.number().min(0).max(1e12);

const ProductScopeInput = z.object({
  productIds: Ids.default([]),
  excludeProductIds: Ids.default([]),
  categoryIds: Ids.default([]),
  excludeCategoryIds: Ids.default([]),
}) satisfies z.ZodType<ProductScope>;

const EarnRowSchema = z.object({
  key: z.string().trim().max(64).optional(),
  name: z.string().max(200),
  kind: z.enum(EARN_ROW_KINDS),
  valueType: z.enum(EARN_VALUE_TYPES),
  conditions: z
    .object({
      minAmount: Amount.nullable().default(null),
      maxAmount: Amount.nullable().default(null),
      firstPurchase: z.boolean().default(false),
      sources: z.array(z.enum(PURCHASE_SOURCES)).max(PURCHASE_SOURCES.length).default([]),
      products: ProductScopeInput.nullable().default(null),
    })
    .default({
      minAmount: null,
      maxAmount: null,
      firstPurchase: false,
      sources: [],
      products: null,
    }),
  /** By column: `all`, or `none` and tier keys; a column left out earns nothing. */
  values: z.record(z.string().max(64), z.number().min(0).max(1e9)),
  cap: z.number().min(0).max(1e9).nullable().default(null),
}) satisfies z.ZodType<EarnRowInput>;

export const EarnTableInput = z.object({
  amountSource: z.enum(['paid', 'total']).default('paid'),
  rounding: z.enum(['floor', 'round', 'none']).default('none'),
  rows: z.array(EarnRowSchema).max(50).default([]),
});

const EarnTableRow = EarnTableInput.extend({
  rows: z.array(EarnRowSchema.extend({ key: z.string() }) satisfies z.ZodType<EarnRow>),
});

const SpendRulesInput = z
  .object({
    minBalance: z.number().min(0).max(1e12).nullable().default(null),
    maxShare: z
      .number()
      .min(0)
      .max(100, 'Points can pay at most 100% of an order')
      .nullable()
      .default(null),
    step: z.number().positive().max(1e9).nullable().default(null),
  })
  .default({ minBalance: null, maxShare: null, step: null }) satisfies z.ZodType<SpendRules>;

const campaignFields = {
  title: Name,
  description: z.string().max(5000).default(''),
  order: z.int().min(0).max(1_000_000).default(0),
  status: z.enum(SCORE_CAMPAIGN_STATUSES).default('active'),
  walletId: Id,
  earnTable: EarnTableInput.default({ amountSource: 'paid', rounding: 'none', rows: [] }),
  spendRules: SpendRulesInput,
  restrictions: ProductScopeInput.default({
    productIds: [],
    excludeProductIds: [],
    categoryIds: [],
    excludeCategoryIds: [],
  }),
  discountCheck: z.boolean().default(false),
};

export const CampaignInput = z.object(campaignFields);

export const CampaignUpdate = CampaignInput.extend({ id: Id });

export const CampaignRow = createSelectSchema(loyaltyScoreCampaigns, {
  earnTable: EarnTableRow,
  spendRules: SpendRulesInput,
  restrictions: ProductScopeInput,
})
  .omit({ orgId: true })
  .extend({ walletName: z.string(), ownerType: z.enum(['customer', 'company', 'user']) });

export type CampaignRow = z.infer<typeof CampaignRow>;

export const CampaignFilters = z.object({
  /** Title. */
  search: z.string().trim().max(200).optional(),
  /** Without one, every campaign but archived ones. */
  status: z.enum(SCORE_CAMPAIGN_STATUSES).optional(),
  walletId: Id.optional(),
});

/** A purchase as loyalty counts it: what the selling side's record holds, in the smallest unit. */
export const Purchase = z.object({
  totalAmount: z.number().min(0).max(1e13),
  /** Paid with money, not with points. */
  paidAmount: z.number().min(0).max(1e13),
  items: z
    .array(
      z.object({
        productId: Id,
        amount: z.number().min(0).max(1e13),
        discounted: z.boolean().default(false),
      }),
    )
    .max(1000)
    .default([]),
});

export type Purchase = z.infer<typeof Purchase>;

const Condition = z.enum(['minAmount', 'maxAmount', 'firstPurchase', 'sources', 'products']);

export const Skip = z.discriminatedUnion('reason', [
  z.object({ reason: z.literal('no-rows') }),
  z.object({ reason: z.literal('no-tier-value'), tier: z.string() }),
  z.object({
    reason: z.literal('conditions-not-met'),
    rows: z.array(z.object({ name: z.string(), unmet: Condition })),
  }),
  z.object({ reason: z.literal('no-amount'), amountSource: z.enum(['paid', 'total']) }),
  z.object({ reason: z.literal('rounded-to-zero') }),
  z.object({ reason: z.literal('held-past-reset'), availableAt: z.string(), resetsAt: z.string() }),
  z.object({ reason: z.literal('not-eligible') }),
]);
