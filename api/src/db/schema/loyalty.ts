import { sql } from 'drizzle-orm';
import { index, jsonb, numeric, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, money, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

// Loyalty's ledger is core's: its wallets, accounts, balances and entries. Sales names core's
// wallets by id, and keeps for each deal and POS order what it settled there, so a record that
// changes owner, stage or payments takes back what it no longer stands for.

/** Who holds a wallet's balances: core's customers, companies or team members. */
export const OWNER_TYPES = ['customer', 'company', 'user'] as const;

export type OwnerType = (typeof OWNER_TYPES)[number];

/** Points, to four decimal places, as an assignment gives them. */
export const points = () => numeric({ precision: 18, scale: 4, mode: 'number' });

/** The records whose points sales settles in core. */
export const SETTLED_TARGETS = ['deal', 'pos_order'] as const;

export type SettledTarget = (typeof SETTLED_TARGETS)[number];

/** What a record moved: points it earned under a campaign, or points it paid with. */
export const SETTLE_DIRECTIONS = ['earn', 'spend'] as const;

export type SettleDirection = (typeof SETTLE_DIRECTIONS)[number];

/**
 * What an earning key was first worked out with, kept so a restate earns the purchase what it
 * earned: whether it was the owner's first purchase under the campaign, the owner's tier then
 * (before the purchase's own tier rule moved it; null: none), and whether they were in the
 * campaign's segment.
 */
export interface EarnBasis {
  firstPurchase: boolean;
  tier: string | null;
  eligible: boolean;
}

/**
 * What a deal or POS order stands at in core, per key of core's `loyalty.settle`: the wallet,
 * the owner, the direction and, for an earning, the campaign. Written once core answers, so a
 * restate knows every key it has to set, the ones the record no longer has included.
 */
export const loyaltySettlements = table(
  'loyalty_settlements',
  {
    id: id(),
    orgId: orgId(),
    targetType: text({ enum: SETTLED_TARGETS }).notNull(),
    targetId: text().notNull(),
    /** Core's wallet. */
    walletId: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    direction: text({ enum: SETTLE_DIRECTIONS }).notNull(),
    /** The score campaign an earning counts under (core's `ruleRef`); empty for a payment. */
    ruleRef: text().notNull().default(''),
    /** What stands in core for the key, as core last answered. */
    points: points().notNull().default(0),
    /** A payment: the money these points pay. An earning: the purchase it counted. */
    amount: money().notNull().default(0),
    /**
     * A payment a save, or a till, is taking before it commits: the money it pays. While it is
     * recent the restate jobs leave the key to that save (`LEASE_MS`) or till (`TILL_HOLD_MS`); an
     * old one is a save that never finished, or a sale that never reached sales.
     */
    wantedAmount: money(),
    wantedAt: timestamp({ withTimezone: true }),
    /**
     * What the key stood at before the save that leased it, for the record as committed: a save
     * that fails puts these points back, not the payment priced again. Null without a lease.
     */
    priorPoints: points(),
    priorAmount: money(),
    /** Why core refused the last change of the key; null once it took one. */
    error: text(),
    /** An earning's basis, decided when the key first earned; null for a payment. */
    earnBasis: jsonb().$type<EarnBasis>(),
    /**
     * When core deleted the key's owner (`forgetDeletedContact`): the record lost its contact, and
     * the key stands as it is until the record is cleared. A member taking the contact off sets
     * none.
     */
    ownerDeletedAt: timestamp({ withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_settlements_org_key').on(
      t.orgId,
      t.targetType,
      t.targetId,
      t.walletId,
      t.ownerType,
      t.ownerId,
      t.direction,
      t.ruleRef,
    ),
    index('sales_loyalty_settlements_org_owner_idx').on(t.orgId, t.ownerType, t.ownerId, t.ruleRef),
    index('sales_loyalty_settlements_org_wanted_idx')
      .on(t.orgId, t.wantedAt)
      .where(sql`${t.wantedAt} is not null`),
  ],
);

/**
 * The tier a deal's or POS order's tier rule last set its owner in a wallet: a restate sets it
 * again only once the record sets another, so a tier a member set by hand since stands.
 */
export const loyaltyTierSets = table(
  'loyalty_tier_sets',
  {
    id: id(),
    orgId: orgId(),
    targetType: text({ enum: SETTLED_TARGETS }).notNull(),
    targetId: text().notNull(),
    /** Core's wallet. */
    walletId: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    /** The tier's key; null: the rule cleared the tier. */
    tier: text(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_tier_sets_org_key').on(
      t.orgId,
      t.targetType,
      t.targetId,
      t.walletId,
      t.ownerType,
      t.ownerId,
    ),
    index('sales_loyalty_tier_sets_org_owner_idx').on(t.orgId, t.ownerType, t.ownerId),
  ],
);

/**
 * The healing pass running in an organisation, one at a time: core delivers it again when it got
 * no answer within 50 s, and a long pass outlives that. A pass beats after each record; one that
 * stopped beating (its process ended) is taken over by the next.
 */
export const loyaltyHealRuns = table(
  'loyalty_heal_runs',
  {
    id: id(),
    orgId: orgId(),
    runId: text().notNull(),
    beatAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex('sales_loyalty_heal_runs_org_key').on(t.orgId)],
);
