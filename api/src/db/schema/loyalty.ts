import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createdAt, id, money, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

// Loyalty: wallets (named balances an owner holds), one account per owner with a balance
// per wallet, and the ledger behind every balance: entries, the lots that back them, tier
// changes and the hourly period runs that release, expire and reset.

/** Who holds a wallet's balances: core's customers, companies or team members. */
export const OWNER_TYPES = ['customer', 'company', 'user'] as const;

export type OwnerType = (typeof OWNER_TYPES)[number];

/** What a frozen account can no longer do with a wallet's balance. */
export const FROZEN_BLOCKS = ['spending', 'all'] as const;

export const RESET_PERIODS = ['never', 'monthly', 'yearly'] as const;

/** What a period reset does to the tier: keep it, clear it, or drop it to the lowest. */
export const TIER_RESETS = ['keep', 'none', 'lowest'] as const;

/** none: points never expire; calendar: cleared at each reset; rolling: `expiryMonths` after earning. */
export const EXPIRY_MODES = ['none', 'calendar', 'rolling'] as const;

export const ACCOUNT_STATUSES = ['active', 'frozen', 'closed'] as const;

/**
 * What an entry did: `add` earned or gave, `subtract` paid with points, `refund` undid an
 * entry (`sourceEntryId`), `expire` let points lapse, `reset` cleared a period's balance.
 */
export const ENTRY_ACTIONS = ['add', 'subtract', 'refund', 'expire', 'reset'] as const;

export type EntryAction = (typeof ENTRY_ACTIONS)[number];

export const LOT_STATUSES = ['pending', 'available', 'closed'] as const;

export const TIER_DIRECTIONS = ['up', 'down'] as const;

export const RUN_STATUSES = ['running', 'done', 'failed'] as const;

/** A tier of a wallet, lowest first; a removed one stays `deprecated` while accounts hold it. */
export interface Tier {
  key: string;
  name: string;
  order: number;
  deprecated?: boolean;
  /**
   * What the wallet's `tierMeasure` must reach in its window for this tier. With a measure each
   * live tier has one, rising from the lowest, whose blank is saved as 0 so everyone reaches it;
   * missing without a measure.
   */
  threshold?: number | null;
}

/** Limits on paying with a wallet's points, the same for deals and POS orders. */
export interface SpendRules {
  /** Points can be spent once the balance reaches this. */
  minBalance: number | null;
  /** The most of a sale, in percent, points may pay. */
  maxShare: number | null;
  /** Points are spent only in multiples of this. */
  step: number | null;
}

/** What qualifies an account for a tier: money spent on purchases, points earned, or purchases made. */
export const TIER_MEASURES = ['spent', 'earned', 'purchases'] as const;

/** Which purchases count: all of them, this calendar year's, or the last `tierWindowMonths` months'. */
export const TIER_WINDOWS = ['lifetime', 'calendar_year', 'rolling'] as const;

/** Points, to four decimal places: a percentage of a purchase rarely comes out whole. */
export const points = () => numeric({ precision: 18, scale: 4, mode: 'number' });

export const loyaltyWallets = table(
  'loyalty_wallets',
  {
    id: id(),
    orgId: orgId(),
    name: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    frozenBlocks: text({ enum: FROZEN_BLOCKS }).notNull().default('spending'),
    tiers: jsonb().$type<Tier[]>().notNull().default([]),
    resetPeriod: text({ enum: RESET_PERIODS }).notNull().default('never'),
    resetTierTo: text({ enum: TIER_RESETS }).notNull().default('keep'),
    /** Only period starts after this reset: turning a reset on never wipes the running period. */
    resetSince: timestamp({ withTimezone: true }),
    /** The start of the last period every account went through. */
    resetLastBoundary: timestamp({ withTimezone: true }),
    expiryMode: text({ enum: EXPIRY_MODES }).notNull().default('none'),
    expiryMonths: integer(),
    /** Purchase earnings wait this many days before they can be spent. */
    pendingDays: integer().notNull().default(0),
    /** Earning: every this much money is one point. */
    currencyRatio: money().notNull(),
    /** Spending: one point pays this much money. */
    pointValue: money().notNull(),
    /** Only members of this core segment (a shared view) earn; null lets everyone. */
    earnSegmentId: text(),
    spendRules: jsonb()
      .$type<SpendRules>()
      .notNull()
      .default({ minBalance: null, maxShare: null, step: null }),
    /**
     * What sets tiers by the tiers' thresholds; null: deal tier rules, a POS's tier, assignments
     * and members set them instead.
     */
    tierMeasure: text({ enum: TIER_MEASURES }),
    tierWindow: text({ enum: TIER_WINDOWS }).notNull().default('lifetime'),
    tierWindowMonths: integer(),
    /** Purchases before this never count toward a tier; null: all of them, however old. */
    tierCountsFrom: timestamp({ withTimezone: true }),
    /** An account keeps the highest tier it reached: falling below a threshold never moves it down. */
    tierOnlyUp: boolean().notNull().default(false),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_wallets_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_wallets_org_created_idx').on(t.orgId, t.createdAt),
  ],
);

/** One per owner, opened the first time anything is written for them. */
export const loyaltyAccounts = table(
  'loyalty_accounts',
  {
    id: id(),
    orgId: orgId(),
    /** Ten random digits, what a member types or a card carries. */
    number: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    status: text({ enum: ACCOUNT_STATUSES }).notNull().default('active'),
    frozenAt: timestamp({ withTimezone: true }),
    frozenBy: text(),
    frozenReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_accounts_org_id_key').on(t.orgId, t.id),
    uniqueIndex('sales_loyalty_accounts_org_number_key').on(t.orgId, t.number),
    uniqueIndex('sales_loyalty_accounts_org_owner_key').on(t.orgId, t.ownerType, t.ownerId),
    index('sales_loyalty_accounts_org_created_idx').on(t.orgId, t.createdAt, t.id),
  ],
);

/**
 * What an account holds in one wallet. `balance` is spendable and may be negative (debt a
 * refund left); `pending` waits for release. Open lots add up to `max(0, balance)` and `pending`.
 */
export const loyaltyBalances = table(
  'loyalty_balances',
  {
    id: id(),
    orgId: orgId(),
    accountId: text().notNull(),
    walletId: text().notNull(),
    balance: points().notNull().default(0),
    pending: points().notNull().default(0),
    tier: text(),
    tierSince: timestamp({ withTimezone: true }),
    /** The start of the last period this balance was reset for. */
    resetAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_balances_org_account_wallet_key').on(
      t.orgId,
      t.accountId,
      t.walletId,
    ),
    index('sales_loyalty_balances_org_wallet_idx').on(t.orgId, t.walletId, t.tier),
    foreignKey({
      columns: [t.orgId, t.accountId],
      foreignColumns: [loyaltyAccounts.orgId, loyaltyAccounts.id],
      name: 'sales_loyalty_balances_account_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_balances_wallet_fk',
    }),
  ],
);

/**
 * The ledger: every balance change is one entry, never edited. A recalculated purchase
 * writes a `refund` of the standing entry (`replacedByEntryId` names its replacement) and
 * the replacement; a `refund` without `replacedByEntryId` is a real refund.
 */
export const loyaltyEntries = table(
  'loyalty_entries',
  {
    id: id(),
    orgId: orgId(),
    accountId: text().notNull(),
    walletId: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    action: text({ enum: ENTRY_ACTIONS }).notNull(),
    /** Signed: what the entry moved. */
    points: points().notNull(),
    /** The spendable balance before it. */
    balanceBefore: points().notNull(),
    /** The score campaign it came from; none for fixed points, adjustments and period runs. */
    campaignId: text(),
    /** The record it was for: `deal`, `pos_order`, as the caller names it. */
    targetType: text(),
    targetId: text(),
    /** What a refund or expiry takes back. */
    sourceEntryId: text(),
    /** On a recalculation's reversal: the entry that took the reversed one's place. */
    replacedByEntryId: text(),
    /** On a replacement: when the first entry of that earning was made, for its lots' dates. */
    lotDatesFrom: timestamp({ withTimezone: true }),
    /** How a campaign counted it, kept as the campaign wrote it. */
    breakdown: jsonb().$type<unknown[]>(),
    description: text(),
    /** The member who did it; for an automation, its owner; for a period run, the wallet's maker. */
    createdBy: text(),
    /** What did it when no member typed it: `automation` or `period_run`, with its id and name. */
    viaType: text(),
    viaId: text(),
    viaName: text(),
    runId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_entries_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_entries_org_account_idx').on(
      t.orgId,
      t.accountId,
      t.walletId,
      t.createdAt,
    ),
    index('sales_loyalty_entries_org_target_idx').on(t.orgId, t.targetType, t.targetId),
    index('sales_loyalty_entries_org_source_idx').on(t.orgId, t.sourceEntryId),
    foreignKey({
      columns: [t.orgId, t.accountId],
      foreignColumns: [loyaltyAccounts.orgId, loyaltyAccounts.id],
      name: 'sales_loyalty_entries_account_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_entries_wallet_fk',
    }),
  ],
);

/**
 * One earning of a balance, with what is left of it. Spending takes the soonest-expiring,
 * then oldest first; pending lots wait for `availableAt`.
 */
export const loyaltyLots = table(
  'loyalty_lots',
  {
    id: id(),
    orgId: orgId(),
    accountId: text().notNull(),
    walletId: text().notNull(),
    /** The entry that earned it; a recalculation moves it to the replacement. */
    entryId: text(),
    amount: points().notNull(),
    remaining: points().notNull(),
    availableAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }),
    status: text({ enum: LOT_STATUSES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('sales_loyalty_lots_org_balance_idx')
      .on(t.orgId, t.accountId, t.walletId, t.status)
      .where(sql`${t.status} <> 'closed'`),
    index('sales_loyalty_lots_org_available_idx')
      .on(t.orgId, t.availableAt)
      .where(sql`${t.status} = 'pending'`),
    index('sales_loyalty_lots_org_expires_idx')
      .on(t.orgId, t.expiresAt)
      .where(sql`${t.status} = 'available'`),
    index('sales_loyalty_lots_org_entry_idx').on(t.orgId, t.entryId),
    foreignKey({
      columns: [t.orgId, t.accountId],
      foreignColumns: [loyaltyAccounts.orgId, loyaltyAccounts.id],
      name: 'sales_loyalty_lots_account_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_lots_wallet_fk',
    }),
  ],
);

/** Every tier change, with who or what moved it and the record it moved for. */
export const loyaltyTierLogs = table(
  'loyalty_tier_logs',
  {
    id: id(),
    orgId: orgId(),
    accountId: text().notNull(),
    walletId: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    fromTier: text(),
    toTier: text(),
    direction: text({ enum: TIER_DIRECTIONS }).notNull(),
    createdBy: text(),
    viaType: text(),
    viaId: text(),
    viaName: text(),
    runId: text(),
    targetType: text(),
    targetId: text(),
    /** What the record was called then. */
    targetName: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('sales_loyalty_tier_logs_org_account_idx').on(t.orgId, t.accountId, t.createdAt),
    index('sales_loyalty_tier_logs_org_target_idx').on(t.orgId, t.targetId),
    foreignKey({
      columns: [t.orgId, t.accountId],
      foreignColumns: [loyaltyAccounts.orgId, loyaltyAccounts.id],
      name: 'sales_loyalty_tier_logs_account_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_tier_logs_wallet_fk',
    }),
  ],
);

/** A period run of the organisation; one continued in batches stays one record. */
export const loyaltyPeriodRuns = table(
  'loyalty_period_runs',
  {
    id: id(),
    orgId: orgId(),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
    status: text({ enum: RUN_STATUSES }).notNull().default('running'),
    batches: integer().notNull().default(0),
    /** Pending lots that became spendable. */
    released: integer().notNull().default(0),
    /** Lots whose points expired. */
    expired: integer().notNull().default(0),
    /** Accounts reset for a new period. */
    reset: integer().notNull().default(0),
    /** Lots or accounts that could not move and wait for the next run. */
    failed: integer().notNull().default(0),
    error: text(),
  },
  (t) => [index('sales_loyalty_period_runs_org_started_idx').on(t.orgId, t.startedAt)],
);
