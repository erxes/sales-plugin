import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createdAt, emptyTextArray, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { couponCampaigns } from './coupons.ts';
import { loyaltyWallets, OWNER_TYPES, points } from './loyalty.ts';
import { voucherCampaigns } from './vouchers.ts';

// Loyalty assignments: a reward given to an audience at once, such as welcome points to a
// segment or a coupon to picked customers. Each run walks the audience in batches and records
// one award per owner, so an owner gets an assignment once however many runs reach them.

/** Who an assignment reaches: the members of a shared view (segment) in core, or picked owners. */
export const ASSIGNMENT_AUDIENCES = ['segment', 'owners'] as const;

/**
 * What each owner gets: points into a wallet, a coupon code of a campaign, a voucher of a
 * campaign, or a wallet's tier.
 */
export const ASSIGNMENT_REWARDS = ['points', 'coupon', 'voucher', 'tier'] as const;

/** `once`: one run, now or at `runAt`. `daily`: a run every day, for the segment's newcomers. */
export const ASSIGNMENT_SCHEDULES = ['once', 'daily'] as const;

/** A draft never runs; an active one runs on its schedule; a finished one-off is done. */
export const ASSIGNMENT_STATUSES = ['draft', 'active', 'done', 'archived'] as const;

export const ASSIGNMENT_RUN_STATUSES = ['running', 'done', 'failed'] as const;

/** `skipped`: the owner can't take it (a frozen account, a wallet of another owner type). */
export const AWARD_STATUSES = ['awarded', 'skipped', 'failed'] as const;

export const loyaltyAssignments = table(
  'loyalty_assignments',
  {
    id: id(),
    orgId: orgId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    status: text({ enum: ASSIGNMENT_STATUSES }).notNull().default('draft'),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    audience: text({ enum: ASSIGNMENT_AUDIENCES }).notNull(),
    /** Core's shared view whose members it reaches. */
    segmentId: text(),
    /** The owners it reaches when `audience` is `owners`. */
    ownerIds: text().array().notNull().default(emptyTextArray),
    reward: text({ enum: ASSIGNMENT_REWARDS }).notNull(),
    /** The wallet a points or tier reward goes into. */
    walletId: text(),
    points: points(),
    /** The campaign whose new code each owner gets. */
    couponCampaignId: text(),
    /** The campaign whose new voucher each owner gets. */
    voucherCampaignId: text(),
    /** The tier's key; an account above it keeps its own. */
    tier: text(),
    schedule: text({ enum: ASSIGNMENT_SCHEDULES }).notNull().default('once'),
    /** The first run waits until then; null: it runs once made active. */
    runAt: timestamp({ withTimezone: true }),
    /** A daily assignment stops running after this. */
    endsAt: timestamp({ withTimezone: true }),
    lastRunAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_assignments_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_assignments_org_created_idx').on(t.orgId, t.createdAt),
    check(
      'sales_loyalty_assignments_audience_check',
      sql`(${t.audience} = 'segment') = (${t.segmentId} is not null)`,
    ),
    check(
      'sales_loyalty_assignments_reward_check',
      sql`(${t.reward} = 'points' and ${t.walletId} is not null and ${t.points} > 0)
        or (${t.reward} = 'coupon' and ${t.couponCampaignId} is not null)
        or (${t.reward} = 'voucher' and ${t.voucherCampaignId} is not null)
        or (${t.reward} = 'tier' and ${t.walletId} is not null and ${t.tier} is not null)`,
    ),
    foreignKey({
      columns: [t.orgId, t.walletId],
      foreignColumns: [loyaltyWallets.orgId, loyaltyWallets.id],
      name: 'sales_loyalty_assignments_wallet_fk',
    }),
    foreignKey({
      columns: [t.orgId, t.couponCampaignId],
      foreignColumns: [couponCampaigns.orgId, couponCampaigns.id],
      name: 'sales_loyalty_assignments_coupon_campaign_fk',
    }),
    foreignKey({
      columns: [t.orgId, t.voucherCampaignId],
      foreignColumns: [voucherCampaigns.orgId, voucherCampaigns.id],
      name: 'sales_loyalty_assignments_voucher_campaign_fk',
    }),
  ],
);

/** One run of an assignment: started by a member or by its schedule, carried on in batches. */
export const loyaltyAssignmentRuns = table(
  'loyalty_assignment_runs',
  {
    id: id(),
    orgId: orgId(),
    assignmentId: text().notNull(),
    status: text({ enum: ASSIGNMENT_RUN_STATUSES }).notNull().default('running'),
    /** Where the run is in the audience: core's list cursor for the next batch. */
    cursor: text(),
    awarded: integer().notNull().default(0),
    skipped: integer().notNull().default(0),
    failed: integer().notNull().default(0),
    error: text(),
    /** The member who started it; null: the schedule. */
    startedBy: text(),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('sales_loyalty_assignment_runs_org_id_key').on(t.orgId, t.id),
    index('sales_loyalty_assignment_runs_org_assignment_idx').on(
      t.orgId,
      t.assignmentId,
      t.startedAt,
    ),
    foreignKey({
      columns: [t.orgId, t.assignmentId],
      foreignColumns: [loyaltyAssignments.orgId, loyaltyAssignments.id],
      name: 'sales_loyalty_assignment_runs_assignment_fk',
    }).onDelete('cascade'),
  ],
);

/** What one owner got from an assignment, or why not. */
export const loyaltyAssignmentAwards = table(
  'loyalty_assignment_awards',
  {
    id: id(),
    orgId: orgId(),
    assignmentId: text().notNull(),
    runId: text().notNull(),
    ownerType: text({ enum: OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    status: text({ enum: AWARD_STATUSES }).notNull(),
    /** Why it was skipped or failed. */
    reason: text(),
    /** The ledger entry of a points reward. */
    entryId: text(),
    /** The code a coupon reward gave. */
    couponId: text(),
    /** The voucher a voucher reward gave. */
    voucherId: text(),
    /** The tier a tier reward set. */
    tier: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // An owner gets an assignment once; a later run retries a skipped or failed one.
    uniqueIndex('sales_loyalty_assignment_awards_org_owner_key').on(
      t.orgId,
      t.assignmentId,
      t.ownerType,
      t.ownerId,
    ),
    index('sales_loyalty_assignment_awards_org_run_idx').on(t.orgId, t.runId),
    index('sales_loyalty_assignment_awards_org_owner_idx').on(t.orgId, t.ownerType, t.ownerId),
    foreignKey({
      columns: [t.orgId, t.assignmentId],
      foreignColumns: [loyaltyAssignments.orgId, loyaltyAssignments.id],
      name: 'sales_loyalty_assignment_awards_assignment_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.runId],
      foreignColumns: [loyaltyAssignmentRuns.orgId, loyaltyAssignmentRuns.id],
      name: 'sales_loyalty_assignment_awards_run_fk',
    }).onDelete('cascade'),
  ],
);
