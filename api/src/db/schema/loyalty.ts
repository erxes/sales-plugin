import { index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, money, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

// Loyalty points are core's: its programmes keep every balance and its history. Sales works out
// what its deals and POS orders earn and pay with, and keeps here what each one stands for in
// core, so a record that changes owner, stage or payments moves only the difference
// (`modules/loyalty/points/`).

/**
 * Who holds vouchers and coupon codes, and whom an assignment reaches: core's customers,
 * companies or team members. Points are only customers' and companies' (`POINT_OWNER_TYPES`).
 */
export const OWNER_TYPES = ['customer', 'company', 'user'] as const;

export type OwnerType = (typeof OWNER_TYPES)[number];

/** Who holds points in core's loyalty programmes. */
export const POINT_OWNER_TYPES = ['customer', 'company'] as const;

/** The records whose points sales keeps in core. */
export const SALE_TARGETS = ['deal', 'pos_order'] as const;

export type SaleTarget = (typeof SALE_TARGETS)[number];

/**
 * What a record stands for in a programme: points it earns under a campaign, points it pays
 * with, or the tier its amount set.
 */
export const SALE_POINT_KINDS = ['earn', 'spend', 'tier'] as const;

export type SalePointKind = (typeof SALE_POINT_KINDS)[number];

/**
 * What an earning was first worked out with, kept so the purchase earns what it earned: whether
 * it was the owner's first under the campaign, the tier they held, and whether they were in the
 * campaign's segment. `automation`: an automation's step earned it, so it stands as the step set
 * it until the step runs again.
 */
export interface EarnBasis {
  firstPurchase: boolean;
  tier: string | null;
  eligible: boolean;
  automation?: boolean;
}

/**
 * What a deal or POS order stands for in core, per programme and owner: written by sales, and
 * core made to match (`points/standing.ts`). A record whose owner, stage or payments change moves
 * only the difference.
 */
export const loyaltySalePoints = table(
  'loyalty_sale_points',
  {
    id: id(),
    orgId: orgId(),
    targetType: text({ enum: SALE_TARGETS }).notNull(),
    targetId: text().notNull(),
    kind: text({ enum: SALE_POINT_KINDS }).notNull(),
    /** An earning's score campaign; a payment's or a tier's programme. */
    ref: text().notNull(),
    /** Core's programme. */
    programId: text().notNull(),
    ownerType: text({ enum: POINT_OWNER_TYPES }).notNull(),
    ownerId: text().notNull(),
    /** What stands in core: the points earned or paid with; 0 for a tier. */
    points: integer().notNull().default(0),
    /** A payment: the money its points pay. An earning: the purchase amount it counted. */
    amount: money().notNull().default(0),
    /** An earning's basis, decided when it first earned. */
    basis: jsonb().$type<EarnBasis>(),
    /** The tier the record's amount set. */
    tier: text(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_loyalty_sale_points_org_key').on(
      t.orgId,
      t.targetType,
      t.targetId,
      t.kind,
      t.ref,
      t.ownerType,
      t.ownerId,
    ),
    index('sales_loyalty_sale_points_org_owner_idx').on(
      t.orgId,
      t.ownerType,
      t.ownerId,
      t.kind,
      t.ref,
    ),
  ],
);
