import { sql } from 'drizzle-orm';
import {
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createdAt, emptyTextArray, id, money, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

// Pricing plans: discounts on products by who buys, where, when and how much.
// Deals and POS orders are priced by them (`modules/pricing/check.ts`).

export const PLAN_STATUSES = ['active', 'draft', 'archived', 'completed'] as const;

/** `default` gives nothing of its own: only its rules discount. `fixed` reads the plan's fixed prices. */
export const PLAN_TYPES = ['default', 'fixed', 'subtraction', 'percentage', 'bonus'] as const;

/** What a rule gives: `default` is the plan's own discount. */
export const RULE_DISCOUNT_TYPES = ['default', 'subtraction', 'percentage', 'bonus'] as const;

/** Rounds the price after the discount to 10^factor whole units of the currency. */
export const PRICE_ADJUST_TYPES = ['none', 'round', 'floor', 'ceil', 'endsWith9'] as const;

/**
 * `public` and `pipelineBase` plans give the prices products show (`pricing.productDiscounts`);
 * `posBase` plans are baked into POS prices when a POS syncs.
 */
export const PLAN_PRIORITIES = ['public', 'posBase', 'pipelineBase'] as const;

/** What the plan's products are. Core products have no vendors, so `vendor` is gone. */
export const APPLY_TYPES = ['product', 'category', 'bundle', 'segment', 'tag'] as const;

export const RULE_TYPES = ['minimum', 'exact', 'every'] as const;

export const EXPIRY_TYPES = ['hour', 'day', 'week', 'month', 'year'] as const;

/** Which moment of a purchase a schedule is read at. */
export const SCHEDULE_MOMENTS = ['checkout', 'orderCreated', 'either'] as const;

interface RuleDiscount {
  discountType: (typeof RULE_DISCOUNT_TYPES)[number];
  /** A percent, or an amount in the smallest unit. */
  discountValue: number;
  /** The product a `bonus` rule gives. */
  bonusProductId: string | null;
  priceAdjustType: (typeof PRICE_ADJUST_TYPES)[number];
  priceAdjustFactor: number;
}

/** Holds on the purchase's total (in the smallest unit). */
export interface PriceRule extends RuleDiscount {
  type: (typeof RULE_TYPES)[number];
  value: number;
}

/** Holds on the line's quantity. */
export interface QuantityRule extends RuleDiscount {
  type: (typeof RULE_TYPES)[number];
  value: number;
}

/** Holds once the product is older than `value` `type`s since it was made. */
export interface ExpiryRule extends RuleDiscount {
  type: (typeof EXPIRY_TYPES)[number];
  value: number;
}

/** A line sold under this core product condition code is priced by this rule alone. */
export interface ConditionRule extends RuleDiscount {
  conditionCode: string;
}

interface WindowTimes {
  /** `HH:mm`; an end earlier than the start runs past midnight, `24:00` ends the day. */
  startTime: string;
  endTime: string;
}

/** A time the plan holds, on the organisation's clock. */
export type ActiveWindow = WindowTimes &
  (
    | { type: 'daily' }
    /** 0 = Sunday … 6. */
    | { type: 'weekly'; weekDays: number[] }
    /** 1–31. */
    | { type: 'monthly'; monthDays: number[] }
    /** `MM-DD`, inclusive; a later start than end wraps the new year. */
    | { type: 'yearly'; fromMonthDay: string; toMonthDay: string }
  );

const textArray = () => text().array().notNull().default(emptyTextArray);

export const pricingPlans = table(
  'pricing_plans',
  {
    id: id(),
    orgId: orgId(),
    name: text().notNull(),
    status: text({ enum: PLAN_STATUSES }).notNull().default('active'),
    type: text({ enum: PLAN_TYPES }).notNull().default('fixed'),
    /** A percent for `percentage`; an amount in the smallest unit for `subtraction`. */
    value: doublePrecision().notNull().default(0),
    priceAdjustType: text({ enum: PRICE_ADJUST_TYPES }).notNull().default('none'),
    priceAdjustFactor: integer().notNull().default(0),
    bonusProductId: text(),
    priority: text({ enum: PLAN_PRIORITIES }),
    applyType: text({ enum: APPLY_TYPES }).notNull().default('product'),
    productIds: textArray(),
    excludeProductIds: textArray(),
    /** Each bundle prices only when every product of it is bought. */
    bundles: jsonb().$type<string[][]>().notNull().default([]),
    /** These categories and the ones under them. */
    categoryIds: textArray(),
    excludeCategoryIds: textArray(),
    tagIds: textArray(),
    excludeTagIds: textArray(),
    /** Core's shared product views. */
    segmentIds: textArray(),
    // Who buys and who brokers: empty lists hold for anyone.
    customerIds: textArray(),
    customerTagIds: textArray(),
    customerExcludeTagIds: textArray(),
    /** Core's shared customer views. */
    customerSegmentIds: textArray(),
    companyIds: textArray(),
    companyTagIds: textArray(),
    companyExcludeTagIds: textArray(),
    companySegmentIds: textArray(),
    userIds: textArray(),
    brokerCustomerIds: textArray(),
    brokerCustomerTagIds: textArray(),
    brokerCustomerExcludeTagIds: textArray(),
    brokerCustomerSegmentIds: textArray(),
    brokerCompanyIds: textArray(),
    brokerCompanyTagIds: textArray(),
    brokerCompanyExcludeTagIds: textArray(),
    brokerCompanySegmentIds: textArray(),
    brokerUserIds: textArray(),
    /** Null: open since forever, or for good. */
    startDate: timestamp({ withTimezone: true }),
    endDate: timestamp({ withTimezone: true }),
    /** `sales_teams`; empty holds anywhere. */
    departmentIds: textArray(),
    branchIds: textArray(),
    /** Deals of this board, pipeline and stage only. */
    boardId: text(),
    pipelineId: text(),
    stageId: text(),
    // Gates: each list, when it has rules, must have one that holds.
    priceRules: jsonb().$type<PriceRule[]>().notNull().default([]),
    quantityRules: jsonb().$type<QuantityRule[]>().notNull().default([]),
    expiryRules: jsonb().$type<ExpiryRule[]>().notNull().default([]),
    conditionRules: jsonb().$type<ConditionRule[]>().notNull().default([]),
    /** With windows the plan holds only inside one of them. */
    activeWindows: jsonb().$type<ActiveWindow[]>().notNull().default([]),
    /** `YYYY-MM-DD` days on which no window starts. */
    closedDates: textArray(),
    scheduleMoment: text({ enum: SCHEDULE_MOMENTS }).notNull().default('checkout'),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pricing_plans_org_id_key').on(t.orgId, t.id),
    index('sales_pricing_plans_org_updated_idx').on(t.orgId, t.updatedAt, t.id),
    index('sales_pricing_plans_org_active_idx')
      .on(t.orgId, t.priority)
      .where(sql`${t.status} = 'active'`),
  ],
);

/** A `fixed` plan's price for one product. */
export const pricingFixedValues = table(
  'pricing_fixed_values',
  {
    id: id(),
    orgId: orgId(),
    planId: text().notNull(),
    productId: text().notNull(),
    /** The product's code when it was set, which the list sorts by. */
    code: text(),
    unit: text(),
    /** Core's price when it was set. */
    unitPrice: money().notNull().default(0),
    newPrice: money().notNull(),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pricing_fixed_values_org_plan_product_key').on(
      t.orgId,
      t.planId,
      t.productId,
    ),
    foreignKey({
      columns: [t.orgId, t.planId],
      foreignColumns: [pricingPlans.orgId, pricingPlans.id],
      name: 'sales_pricing_fixed_values_plan_fk',
    }).onDelete('cascade'),
  ],
);
