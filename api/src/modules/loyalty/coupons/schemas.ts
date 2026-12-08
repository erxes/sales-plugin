import { FilterParam } from '@erxes/plugin-sdk/filter';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  CAMPAIGN_STATUSES,
  CHAR_SETS,
  type CodeRule,
  COUPON_KINDS,
  couponCampaigns,
  type CouponRestrictions,
  coupons,
} from '#/db/schema/coupons.ts';
import { BUYER_TYPES } from '#/db/schema/pos.ts';
import { Amount } from '#/db/schema/posPayments.ts';
import { Id, Ids, Name, Quantity } from '#/modules/shared.ts';

const Money = z.int().min(0).max(1_000_000_000_000);
const Count = z.int().min(1).max(1_000_000);

const CodeRuleInput = z.object({
  staticCode: z
    .string()
    .trim()
    .max(100)
    .transform((code) => code.toUpperCase().replaceAll(/\s+/g, '') || null)
    .nullable()
    .default(null),
  size: z.int().min(1).max(10_000).default(1),
  codeLength: z.int().min(1).max(50).default(6),
  prefix: z.string().trim().max(20).default(''),
  postfix: z.string().trim().max(20).default(''),
  charSet: z.array(z.enum(CHAR_SETS)).min(1).max(CHAR_SETS.length).default(['A-Z', '0-9']),
  pattern: z.string().trim().max(50).default(''),
  usageLimit: Count.default(1),
  redemptionLimitPerUser: Count.nullable().default(1),
}) satisfies z.ZodType<CodeRule>;

/** The sales a coupon or voucher applies to, as a campaign form sends them. */
export const RestrictionsInput = z.object({
  minimumSpend: Money.nullable().default(null),
  maximumSpend: Money.nullable().default(null),
  categoryIds: Ids.default([]),
  excludeCategoryIds: Ids.default([]),
  productIds: Ids.default([]),
  excludeProductIds: Ids.default([]),
}) satisfies z.ZodType<CouponRestrictions>;

const campaignFields = {
  title: Name,
  description: z.string().max(5000).default(''),
  status: z.enum(CAMPAIGN_STATUSES).default('active'),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  finishDateOfUse: z.coerce.date().nullable().default(null),
  kind: z.enum(COUPON_KINDS),
  /** A percent up to 100, or a whole amount in the smallest unit. */
  value: z.number().min(0).max(1_000_000_000_000),
  codeRule: CodeRuleInput.default(CodeRuleInput.parse({})),
  restrictions: RestrictionsInput.default(RestrictionsInput.parse({})),
  /** Points a customer pays for one code; null: not for sale. */
  buyScore: z.int().min(0).max(1_000_000_000).nullable().default(null),
  /** The programme whose points buy a code; needed with `buyScore`. */
  buyProgramId: Id.nullable().default(null),
};

export const CampaignInput = z.object(campaignFields);

export type CampaignInput = z.infer<typeof CampaignInput>;

/** Only the fields sent change; the dates and code rule are checked as they end up. */
export const CampaignUpdate = z
  .object({
    title: campaignFields.title,
    description: z.string().max(5000),
    status: z.enum(CAMPAIGN_STATUSES),
    startDate: campaignFields.startDate,
    endDate: campaignFields.endDate,
    finishDateOfUse: z.coerce.date().nullable(),
    kind: campaignFields.kind,
    value: campaignFields.value,
    codeRule: CodeRuleInput,
    restrictions: RestrictionsInput,
    buyScore: z.int().min(0).max(1_000_000_000).nullable(),
    buyProgramId: Id.nullable(),
  })
  .partial()
  .extend({ id: Id });

export const CampaignRow = createSelectSchema(couponCampaigns, {
  codeRule: CodeRuleInput,
  restrictions: RestrictionsInput,
}).omit({ orgId: true });

export const CampaignFilters = z.object({
  /** Title. */
  search: z.string().trim().max(200).optional(),
  status: z.enum(CAMPAIGN_STATUSES).optional(),
});

export const CouponRow = createSelectSchema(coupons)
  .omit({ orgId: true })
  .extend({ campaignTitle: z.string() });

export const CouponFilters = z.object({
  campaignId: Id.optional(),
  /** Code. */
  search: z.string().trim().max(200).optional(),
  /** The filter bar's conditions on the fields in `couponFilterFields`. */
  filter: FilterParam.optional(),
});

export type CouponFilters = z.infer<typeof CouponFilters>;

export const Code = z.string().trim().min(1).max(100);

/** What a checked code gives: its campaign's title, kind and value. */
export const CheckedCoupon = z.object({
  code: z.string(),
  title: z.string(),
  kind: z.enum(COUPON_KINDS),
  value: z.number(),
});

/** A code the POS cashier types, with the order's buyer and lines at their prices. */
export const PosCouponCheck = z.object({
  code: Code,
  buyerType: z.enum(BUYER_TYPES).nullish(),
  buyerId: Id.nullish(),
  /** The client's id for the order, once it was pushed: the coupon it redeemed passes again. */
  orderId: Id.nullish(),
  lines: z
    .array(z.object({ productId: Id, quantity: Quantity(1_000_000), unitPrice: Amount }))
    .max(500),
});

/** What the code takes off a POS order: the percent off each product it covers. */
export const PosCouponChecked = CheckedCoupon.extend({
  discounts: z.array(z.object({ productId: z.string(), discountPercent: z.number() })),
});
