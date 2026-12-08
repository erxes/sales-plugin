import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PROBABILITIES } from '#/db/schema/pipelines.ts';
import {
  DEAL_RULE_REACHES,
  EARN_ROW_KINDS,
  EARN_VALUE_TYPES,
  type EarnRow,
  loyaltyDealRules,
  loyaltyScoreCampaigns,
  type ProductScope,
  PURCHASE_SOURCES,
  SCORE_CAMPAIGN_STATUSES,
} from '#/db/schema/scores.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';
import { PointOwner } from '../schemas.ts';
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
  /** Points are whole: the total is rounded down, or to the nearest. */
  rounding: z.enum(['floor', 'round']).default('floor'),
  rows: z.array(EarnRowSchema).max(50).default([]),
});

const EarnTableRow = EarnTableInput.extend({
  rows: z.array(EarnRowSchema.extend({ key: z.string() }) satisfies z.ZodType<EarnRow>),
});

const campaignFields = {
  title: Name,
  description: z.string().max(5000).default(''),
  order: z.int().min(0).max(1_000_000).default(0),
  status: z.enum(SCORE_CAMPAIGN_STATUSES).default('active'),
  programId: Id,
  /** Every this much money a row counts is one point; null: the programme's point value. */
  moneyPerPoint: z.int().min(1).max(1e12).nullable().default(null),
  /** Only members of this core segment (a shared view) earn; null lets everyone. */
  earnSegmentId: Id.nullable().default(null),
  earnTable: EarnTableInput.default({ amountSource: 'paid', rounding: 'floor', rows: [] }),
  restrictions: ProductScopeInput.default({
    productIds: [],
    excludeProductIds: [],
    categoryIds: [],
    excludeCategoryIds: [],
  }),
  discountCheck: z.boolean().default(false),
};

const Probability = z.enum(PROBABILITIES);

/** Where a rule reaches and earns. An id keeps a saved rule in its place; none: a new one. */
const placeFields = {
  id: Id.optional(),
  reach: z.enum(DEAL_RULE_REACHES),
  boardId: Id.nullable().default(null),
  pipelineId: Id.nullable().default(null),
  earnProbability: Probability.nullable().default(null),
  earnStageIds: Ids.default([]),
};

/** Where deals earn a campaign's points, and where they give them back. */
export const PointsRuleInput = z.object({
  ...placeFields,
  refundProbability: Probability.nullable().default(null),
  refundStageIds: Ids.default([]),
});

export type PointsRuleInput = z.infer<typeof PointsRuleInput>;

/** Where deals set a programme's tier by their amount, in bands of the smallest unit. */
export const TierRuleInput = z.object({
  ...placeFields,
  programId: Id,
  bands: z
    .array(
      z.object({
        tier: z.string().min(1).max(64),
        min: z.number().min(0).nullable(),
        max: z.number().min(0).nullable(),
      }),
    )
    .max(50),
  onlyUpgrade: z.boolean().default(false),
});

export type TierRuleInput = z.infer<typeof TierRuleInput>;

/** A rule, with the names of the board, pipeline and stages it reaches. */
export const DealRuleRow = createSelectSchema(loyaltyDealRules, {
  bands: z.array(
    z.object({ tier: z.string(), min: z.number().nullish(), max: z.number().nullish() }),
  ),
})
  .omit({ orgId: true })
  .extend({
    boardName: z.string().nullable(),
    pipelineName: z.string().nullable(),
    earnStageNames: z.array(z.string()),
    refundStageNames: z.array(z.string()),
  });

export const CampaignInput = z.object({
  ...campaignFields,
  /** Where deals earn it; a POS earns it when it names the campaign. */
  dealRules: z.array(PointsRuleInput).max(20).default([]),
});

export const CampaignUpdate = CampaignInput.extend({ id: Id });

/** A campaign, with where it earns: its deal rules, and the POS that earn it. */
export const CampaignRow = createSelectSchema(loyaltyScoreCampaigns, {
  earnTable: EarnTableRow,
  restrictions: ProductScopeInput,
})
  .omit({ orgId: true })
  .extend({
    /** The programme as core lists it for sales; null while it is gone or no longer shared. */
    programName: z.string().nullable(),
    dealRules: z.array(DealRuleRow),
    posNames: z.array(z.string()),
  });

export type CampaignRow = z.infer<typeof CampaignRow>;

export const CampaignFilters = z.object({
  /** Title. */
  search: z.string().trim().max(200).optional(),
  /** Without one, every campaign but archived ones. */
  status: z.enum(SCORE_CAMPAIGN_STATUSES).optional(),
  programId: Id.optional(),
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
  z.object({ reason: z.literal('not-eligible') }),
]);

/**
 * A POS till's sale before it is pushed: its buyer, lines at their list prices with their
 * discounts, and its total. `orderClientId`: the order's id on the till, once pushed.
 */
export const PosEarnPreview = PointOwner.extend({
  lines: z
    .array(
      z.object({
        productId: Id,
        quantity: z.number().positive().max(1_000_000),
        unitPrice: z.number().min(0).max(1e13),
        discount: z.number().min(0).max(1e13),
      }),
    )
    .max(500),
  totalAmount: z.number().min(0).max(1e13),
  orderClientId: z.string().trim().min(1).max(100).optional(),
});

/**
 * What a sale may pay with a programme's points, in the smallest currency unit, and the balance
 * behind it: the owner's, with what the sale already pays from it. `blocked` says why it may pay
 * nothing more.
 */
export const SpendLimit = z.object({
  programName: z.string(),
  balance: z.number(),
  pointValue: z.number(),
  maxAmount: z.number(),
  blocked: z.enum(['belowMin', 'empty']).nullable(),
});

/**
 * A POS till's sale and one of its POS's points payment types: the buyer, the sale's total, and
 * `orderClientId`, the order's id on the till once pushed, so what it paid stays available.
 */
export const PosSpendLimit = PointOwner.extend({
  paymentType: z.string().trim().min(1).max(50),
  totalAmount: z.number().min(0).max(1e13),
  orderClientId: z.string().trim().min(1).max(100).optional(),
});

/** A points payment the till is about to take: `amount` is all the sale pays from the programme. */
export const PosSpendCheck = PosSpendLimit.extend({ amount: z.number().min(0).max(1e13) });

/** The points that payment costs. */
export const PosSpendCheckAnswer = z.object({ points: z.number() });

/** What the sale earns under the POS's earning campaign; null when the POS earns nothing. */
export const PosEarnPreviewAnswer = z.object({
  earn: z
    .object({
      campaignTitle: z.string(),
      programName: z.string(),
      /** Null when the campaign can't earn for the buyer: `error` says why. */
      points: z.number().nullable(),
      skips: z.array(Skip),
      error: z.string().nullable(),
    })
    .nullable(),
});
