import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { createdAt, emptyTextArray, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { loyaltyWallets } from './loyalty.ts';
import { PROBABILITIES } from './pipelines.ts';

// Score campaigns: how purchases earn points into a wallet and how its points pay for them, and
// the deal rules that say at which stages deals earn, give back, or set a tier.

/** One tier a purchase of an amount earns, ends inclusive; no `min` or `max`: open on that side. */
export interface TierBand {
  tier: string;
  min?: number | null;
  max?: number | null;
}

/** The products a campaign or an earning row counts; empty lists cover every product. */
export interface ProductScope {
  productIds: string[];
  excludeProductIds: string[];
  /** These categories and the ones under them. */
  categoryIds: string[];
  excludeCategoryIds: string[];
}

export const SCORE_CAMPAIGN_STATUSES = ['active', 'draft', 'archived'] as const;

/** `base`: only the first matching base row earns. `bonus`: every matching bonus row adds. */
export const EARN_ROW_KINDS = ['base', 'bonus'] as const;

/**
 * How a row's value reads. `percent`: N% of the amount, turned into points by the wallet's
 * money per point. `multiplier`: on a base row the amount's points times N; on a bonus row the
 * base points times N, of which the base already gave one. `fixed`: N points (bonus rows).
 */
export const EARN_VALUE_TYPES = ['percent', 'multiplier', 'fixed'] as const;

/** What a purchase came from, which an earning row may require. */
export const PURCHASE_SOURCES = ['deal', 'pos_order'] as const;

export interface EarnRow {
  /** What automations' row choices refer to; kept across edits. */
  key: string;
  name: string;
  kind: (typeof EARN_ROW_KINDS)[number];
  valueType: (typeof EARN_VALUE_TYPES)[number];
  conditions: {
    /** The purchase's total must be at least, or at most, this (smallest unit). */
    minAmount: number | null;
    maxAmount: number | null;
    /** No earning from this campaign on another record yet. */
    firstPurchase: boolean;
    sources: (typeof PURCHASE_SOURCES)[number][];
    /** Narrows both whether the row applies and the amount it counts; null: every product. */
    products: ProductScope | null;
  };
  /** `all`: the same for everyone; otherwise `none` (no tier) and tier keys. A missing cell earns nothing. */
  values: Record<string, number>;
  /** At most this many points from the row. */
  cap: number | null;
}

export interface EarnTable {
  /** `paid`: what was paid with money; `total`: the whole purchase. */
  amountSource: 'paid' | 'total';
  rounding: 'floor' | 'round' | 'none';
  rows: EarnRow[];
}

/** Limits on paying with points. */
export interface SpendRules {
  /** Points can be spent once the balance reaches this. */
  minBalance: number | null;
  /** The most of an order, in percent, points may pay. */
  maxShare: number | null;
  /** Points are spent only in multiples of this. */
  step: number | null;
}

/**
 * How purchases earn into one wallet (its earning table) and how its points pay for them
 * (its spending rules). Only an active campaign earns or spends; archived ones are kept.
 */
export const loyaltyScoreCampaigns = table(
  'loyalty_score_campaigns',
  {
    id: id(),
    orgId: orgId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    order: integer().notNull().default(0),
    status: text({ enum: SCORE_CAMPAIGN_STATUSES }).notNull().default('active'),
    /** The wallet it earns into and spends from; its owner type is the campaign's. */
    walletId: text().notNull(),
    earnTable: jsonb()
      .$type<EarnTable>()
      .notNull()
      .default({ amountSource: 'paid', rounding: 'none', rows: [] }),
    spendRules: jsonb()
      .$type<SpendRules>()
      .notNull()
      .default({ minBalance: null, maxShare: null, step: null }),
    /** With a purchase's items, only these products count. */
    restrictions: jsonb()
      .$type<ProductScope>()
      .notNull()
      .default({ productIds: [], excludeProductIds: [], categoryIds: [], excludeCategoryIds: [] }),
    /** Discounted items count for nothing. */
    discountCheck: boolean().notNull().default(false),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_score_campaigns_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_score_campaigns_org_order_idx').on(t.orgId, t.order, t.createdAt),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_score_campaigns_wallet_fk',
    }),
  ],
);

/** Which stages a deal rule reaches: every board's, one board's, or one pipeline's own. */
export const DEAL_RULE_REACHES = ['every_board', 'every_pipeline', 'specific_stages'] as const;

/**
 * Where deals earn a campaign's points and give them back (`campaignId`), or where they set a
 * wallet's tier by the purchase amount (`walletId` with `bands`). A wider rule names stages by
 * probability, a pipeline's own by id; for one campaign, or for the tier, the narrowest rule
 * reaching a stage decides.
 */
export const loyaltyDealRules = table(
  'loyalty_deal_rules',
  {
    id: id(),
    orgId: orgId(),
    reach: text({ enum: DEAL_RULE_REACHES }).notNull(),
    boardId: text(),
    pipelineId: text(),
    earnProbability: text({ enum: PROBABILITIES }),
    earnStageIds: text().array().notNull().default(emptyTextArray),
    refundProbability: text({ enum: PROBABILITIES }),
    refundStageIds: text().array().notNull().default(emptyTextArray),
    campaignId: text(),
    walletId: text(),
    bands: jsonb().$type<TierBand[]>().notNull().default([]),
    /** A purchase never moves the tier down. */
    onlyUpgrade: boolean().notNull().default(false),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('sales_loyalty_deal_rules_org_created_idx').on(t.orgId, t.createdAt),
    check(
      'sales_loyalty_deal_rules_kind_check',
      sql`(${t.campaignId} is null) <> (${t.walletId} is null)`,
    ),
    foreignKey({
      columns: [t.orgId, t.campaignId],
      foreignColumns: [loyaltyScoreCampaigns.orgId, loyaltyScoreCampaigns.id],
      name: 'sales_loyalty_deal_rules_campaign_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_deal_rules_wallet_fk',
    }).onDelete('cascade'),
  ],
);
