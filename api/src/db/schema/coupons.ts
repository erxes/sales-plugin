import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { loyaltyWallets, OWNER_TYPES } from './loyalty.ts';

// Loyalty coupons: a campaign says what its codes take off a sale and which
// codes it makes; each code counts its uses, one per deal or POS order.

/** Active campaigns' codes work; a draft's don't yet; trash keeps a used campaign's codes. */
export const CAMPAIGN_STATUSES = ['active', 'draft', 'trash'] as const;

/** `amount` takes `value` off the sale in the smallest unit; `percent` takes `value` %. */
export const COUPON_KINDS = ['amount', 'percent'] as const;

/** `new` unused, `in_use` used and still has uses, `done` used up. */
export const COUPON_STATUSES = ['new', 'in_use', 'done'] as const;

/** What a coupon is used on. */
export const COUPON_TARGETS = ['deal', 'pos_order'] as const;

/** Letters and digits a generated code is made of. */
export const CHAR_SETS = ['A-Z', 'a-z', '0-9', 'А-Я', 'а-я'] as const;

/** How a campaign makes its codes. */
export interface CodeRule {
  /** One code everyone types; the rest of the rule is ignored. */
  staticCode: string | null;
  /** How many codes one generation makes. */
  size: number;
  codeLength: number;
  prefix: string;
  postfix: string;
  charSet: (typeof CHAR_SETS)[number][];
  /** `#` takes a generated character, anything else stays (`##-##`); empty: `codeLength` of them. */
  pattern: string;
  /** Uses each code allows. */
  usageLimit: number;
  /** Uses each code allows one customer; null: no limit per customer. */
  redemptionLimitPerUser: number | null;
}

/** The sales a coupon applies to; empty lists cover every product. */
export interface CouponRestrictions {
  /** In the smallest unit; the sale's total must be at least, or at most, this. */
  minimumSpend: number | null;
  maximumSpend: number | null;
  /** These categories and the ones under them. */
  categoryIds: string[];
  excludeCategoryIds: string[];
  productIds: string[];
  excludeProductIds: string[];
}

export const couponCampaigns = table(
  'loyalty_coupon_campaigns',
  {
    id: id(),
    orgId: orgId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    status: text({ enum: CAMPAIGN_STATUSES }).notNull().default('active'),
    startDate: timestamp({ withTimezone: true }).notNull(),
    endDate: timestamp({ withTimezone: true }).notNull(),
    /** Codes work until then; none: until `endDate`. */
    finishDateOfUse: timestamp({ withTimezone: true }),
    kind: text({ enum: COUPON_KINDS }).notNull(),
    /** A percent, or an amount in the smallest unit. */
    value: doublePrecision().notNull(),
    codeRule: jsonb().$type<CodeRule>().notNull(),
    restrictions: jsonb().$type<CouponRestrictions>().notNull(),
    /** Points a customer pays to buy one of its codes; null: not for sale. */
    buyScore: integer(),
    /** The wallet whose points buy a code. */
    buyWalletId: text(),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_coupon_campaigns_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_coupon_campaigns_org_created_idx').on(t.orgId, t.createdAt),
    foreignKey({
      columns: [t.orgId, t.buyWalletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_coupon_campaigns_buy_wallet_fk',
    }),
  ],
);

export const coupons = table(
  'loyalty_coupons',
  {
    id: id(),
    orgId: orgId(),
    campaignId: text().notNull(),
    code: text().notNull(),
    usageLimit: integer().notNull().default(1),
    usageCount: integer().notNull().default(0),
    /** Null: no limit per customer. */
    redemptionLimitPerUser: integer(),
    status: text({ enum: COUPON_STATUSES }).notNull().default('new'),
    /** Who it was given to (an assignment, a purchase with points): only their sales use it. */
    ownerType: text({ enum: OWNER_TYPES }),
    ownerId: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_coupons_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_coupons_org_owner_idx')
      .on(t.orgId, t.ownerType, t.ownerId)
      .where(sql`${t.ownerId} is not null`),
    check(
      'sales_loyalty_coupons_owner_check',
      sql`(${t.ownerType} is null) = (${t.ownerId} is null)`,
    ),
    // A code finds one coupon.
    uniqueIndex('sales_loyalty_coupons_org_code_key').on(t.orgId, t.code),
    index('sales_loyalty_coupons_org_campaign_idx').on(t.orgId, t.campaignId),
    index('sales_loyalty_coupons_org_created_idx').on(t.orgId, t.createdAt),
    check('sales_loyalty_coupons_usage_check', sql`${t.usageLimit} >= 1 and ${t.usageCount} >= 0`),
    foreignKey({
      columns: [t.orgId, t.campaignId],
      foreignColumns: [couponCampaigns.orgId, couponCampaigns.id],
      name: 'sales_loyalty_coupons_campaign_fk',
    }),
  ],
);

/**
 * A coupon on a deal or POS order: one per sale. Taken off the sale before it is redeemed;
 * redeemed once the deal is won or the order paid, which counts one use.
 */
export const couponUses = table(
  'loyalty_coupon_uses',
  {
    id: id(),
    orgId: orgId(),
    couponId: text().notNull(),
    targetType: text({ enum: COUPON_TARGETS }).notNull(),
    targetId: text().notNull(),
    /** The customer, company or member the sale is for. */
    ownerType: text({ enum: ['customer', 'company', 'user'] }),
    ownerId: text(),
    redeemedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_coupon_uses_org_target_key').on(t.orgId, t.targetType, t.targetId),
    index('sales_loyalty_coupon_uses_org_coupon_idx').on(t.orgId, t.couponId, t.ownerId),
    foreignKey({
      columns: [t.orgId, t.couponId],
      foreignColumns: [coupons.orgId, coupons.id],
      name: 'sales_loyalty_coupon_uses_coupon_fk',
    }).onDelete('cascade'),
  ],
);
