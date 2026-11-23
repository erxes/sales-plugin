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
import { createdAt, emptyTextArray, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { CAMPAIGN_STATUSES, COUPON_KINDS, type CouponRestrictions } from './coupons.ts';
import { loyaltyWallets, OWNER_TYPES } from './loyalty.ts';

// Loyalty vouchers: a campaign says what each of its vouchers gives, and every voucher belongs to
// one customer, company or team member. A discount voucher is picked on one sale, held for it while
// the sale is open and used once the sale is won or paid. A bonus voucher gives units of one
// product free on its owner's sales by itself, until they run out.

/**
 * `discount`: `kind` and `value` off the products its restrictions cover, picked on one sale.
 * `bonus`: `bonusCount` units of `bonusProductId` free, taken on the owner's sales by themselves.
 */
export const VOUCHER_TYPES = ['discount', 'bonus'] as const;

/**
 * `new` unused, `held` picked on an open sale, `used`, `cancelled` taken back by a member.
 * Expired is read from the dates (`expiresAt` in the module), never written.
 */
export const VOUCHER_STATUSES = ['new', 'held', 'used', 'cancelled'] as const;

/** Over what a campaign's owner limit counts: all of it, the calendar year or the month. */
export const OWNER_LIMIT_PERIODS = ['campaign', 'year', 'month'] as const;

/** The unit of how long each voucher works once issued. */
export const VALIDITY_UNITS = ['day', 'week', 'month'] as const;

/** How a voucher came to its owner. */
export const VOUCHER_SOURCES = ['manual', 'assignment', 'automation', 'purchase'] as const;

/** What a voucher is used on. */
export const VOUCHER_TARGETS = ['deal', 'pos_order'] as const;

/** A voucher's history, one row per step. */
export const VOUCHER_ACTIONS = [
  'issued',
  'held',
  'released',
  'used',
  'returned',
  'cancelled',
  'marked_used',
  'extended',
] as const;

export const voucherCampaigns = table(
  'loyalty_voucher_campaigns',
  {
    id: id(),
    orgId: orgId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    status: text({ enum: CAMPAIGN_STATUSES }).notNull().default('active'),
    /** It issues vouchers from then; null: from the start. */
    startDate: timestamp({ withTimezone: true }),
    /** It issues vouchers until then; null: with no end. */
    endDate: timestamp({ withTimezone: true }),
    /** No voucher of it works after this, whatever its own term. */
    finishDateOfUse: timestamp({ withTimezone: true }),
    voucherType: text({ enum: VOUCHER_TYPES }).notNull(),
    /** A discount voucher's kind; null for a bonus voucher. */
    kind: text({ enum: COUPON_KINDS }),
    /** A percent, or an amount in the smallest unit; 0 for a bonus voucher. */
    value: doublePrecision().notNull().default(0),
    restrictions: jsonb().$type<CouponRestrictions>().notNull(),
    bonusProductId: text(),
    bonusCount: integer(),
    /** Vouchers one owner may get within `ownerLimitPeriod`; null: no limit. */
    ownerLimit: integer(),
    ownerLimitPeriod: text({ enum: OWNER_LIMIT_PERIODS }).notNull().default('campaign'),
    /** Each voucher works this many `validityUnit`s from when it is issued; null: until the campaign ends. */
    validityCount: integer(),
    validityUnit: text({ enum: VALIDITY_UNITS }).notNull().default('month'),
    /** Points an owner pays for one voucher; null: not for sale. */
    buyScore: integer(),
    /** The wallet whose points buy a voucher. */
    buyWalletId: text(),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_voucher_campaigns_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_voucher_campaigns_org_created_idx').on(t.orgId, t.createdAt),
    check(
      'sales_loyalty_voucher_campaigns_terms_check',
      sql`(${t.voucherType} = 'discount' and ${t.kind} is not null)
        or (${t.voucherType} = 'bonus' and ${t.kind} is null and ${t.bonusProductId} is not null and ${t.bonusCount} >= 1)`,
    ),
    check(
      'sales_loyalty_voucher_campaigns_limits_check',
      sql`(${t.ownerLimit} is null or ${t.ownerLimit} >= 1)
        and (${t.validityCount} is null or ${t.validityCount} >= 1)`,
    ),
    foreignKey({
      columns: [t.orgId, t.buyWalletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_voucher_campaigns_buy_wallet_fk',
    }),
  ],
);

export const vouchers = table(
  'loyalty_vouchers',
  {
    id: id(),
    orgId: orgId(),
    campaignId: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    status: text({ enum: VOUCHER_STATUSES }).notNull().default('new'),
    // What it gives, kept from its campaign when it was issued: a later change of the campaign
    // changes no voucher already given.
    voucherType: text({ enum: VOUCHER_TYPES }).notNull(),
    kind: text({ enum: COUPON_KINDS }),
    value: doublePrecision().notNull().default(0),
    restrictions: jsonb().$type<CouponRestrictions>().notNull(),
    bonusProductId: text(),
    bonusCount: integer(),
    /** Bonus units its redeemed uses took. */
    bonusUsed: integer().notNull().default(0),
    /** Its own end; null: it follows its campaign's. The campaign's finish date of use closes it too. */
    endsAt: timestamp({ withTimezone: true }),
    source: text({ enum: VOUCHER_SOURCES }).notNull().default('manual'),
    /** The assignment, automation run or ledger entry it came from. */
    sourceId: text(),
    usedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelledBy: text(),
    cancelReason: text(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_vouchers_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_vouchers_org_owner_idx').on(t.orgId, t.ownerType, t.ownerId, t.status),
    index('sales_loyalty_vouchers_org_campaign_idx').on(t.orgId, t.campaignId, t.createdAt),
    index('sales_loyalty_vouchers_org_created_idx').on(t.orgId, t.createdAt),
    check(
      'sales_loyalty_vouchers_terms_check',
      sql`(${t.voucherType} = 'discount' and ${t.kind} is not null)
        or (${t.voucherType} = 'bonus' and ${t.kind} is null and ${t.bonusProductId} is not null
          and ${t.bonusCount} >= 1 and ${t.bonusUsed} between 0 and ${t.bonusCount})`,
    ),
    foreignKey({
      columns: [t.orgId, t.campaignId],
      foreignColumns: [voucherCampaigns.orgId, voucherCampaigns.id],
      name: 'sales_loyalty_vouchers_campaign_fk',
    }),
  ],
);

/**
 * A voucher on a deal or POS order. Held while the sale is open (`redeemedAt` null), redeemed
 * once the deal is won or the order paid. A discount voucher has at most one; a bonus voucher one
 * per sale it gives units on.
 */
export const voucherUses = table(
  'loyalty_voucher_uses',
  {
    id: id(),
    orgId: orgId(),
    voucherId: text().notNull(),
    targetType: text({ enum: VOUCHER_TARGETS }).notNull(),
    targetId: text().notNull(),
    /** Bonus units it takes; 1 for a discount voucher. */
    quantity: integer().notNull().default(1),
    /**
     * The sale's products a discount voucher's restrictions cover, as core's catalog read when it
     * was last priced: a deal's lines ticked as it is won take the discount without asking core.
     */
    coveredProductIds: text().array().notNull().default(emptyTextArray),
    redeemedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_voucher_uses_org_voucher_target_key').on(
      t.orgId,
      t.voucherId,
      t.targetType,
      t.targetId,
    ),
    index('sales_loyalty_voucher_uses_org_target_idx').on(t.orgId, t.targetType, t.targetId),
    check('sales_loyalty_voucher_uses_quantity_check', sql`${t.quantity} >= 1`),
    foreignKey({
      columns: [t.orgId, t.voucherId],
      foreignColumns: [vouchers.orgId, vouchers.id],
      name: 'sales_loyalty_voucher_uses_voucher_fk',
    }),
  ],
);

/** What happened to a voucher, oldest first: who did it, on which sale, and why. */
export const voucherHistory = table(
  'loyalty_voucher_history',
  {
    id: id(),
    orgId: orgId(),
    voucherId: text().notNull(),
    action: text({ enum: VOUCHER_ACTIONS }).notNull(),
    targetType: text({ enum: VOUCHER_TARGETS }),
    targetId: text(),
    note: text().notNull().default(''),
    /** The member, or `plugin:<name>` for another plugin's call. */
    createdBy: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('sales_loyalty_voucher_history_org_voucher_idx').on(t.orgId, t.voucherId, t.createdAt),
    foreignKey({
      columns: [t.orgId, t.voucherId],
      foreignColumns: [vouchers.orgId, vouchers.id],
      name: 'sales_loyalty_voucher_history_voucher_fk',
    }).onDelete('cascade'),
  ],
);
