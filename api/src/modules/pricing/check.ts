import {
  and,
  arrayContains,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type Tx, withOrg } from '#/db/client.ts';
import { type ActiveWindow, pricingFixedValues, pricingPlans } from '#/db/schema/pricing.ts';
import type { Party } from './eligibility.ts';
import { pricingLookups } from './lookups.ts';
import { priceLines } from './price.ts';
import type { PricedItem } from './rules.ts';
import type { MatchedMoment } from './schedule.ts';

/**
 * `exclude` prices a purchase: POS base plans are already in its prices, pipeline base ones in
 * the prices products show. `only` gives the POS base plans, which a POS bakes in at sync.
 */
type PrioritizeRule = 'exclude' | 'only';

/** Where, when and for whom a purchase is priced. */
export interface PricingQuery {
  prioritizeRule: PrioritizeRule;
  /** The checkout moment; now when missing. */
  date?: Date | undefined;
  /** When the order or deal began; missing means it begins at checkout. */
  orderCreatedAt?: Date | undefined;
  /** The purchase's total, which price rules read, in the smallest unit. */
  totalAmount: number;
  currency: string;
  branchId?: string | null | undefined;
  departmentId?: string | null | undefined;
  boardId?: string | null | undefined;
  pipelineId?: string | null | undefined;
  stageId?: string | null | undefined;
  customer?: Party | undefined;
  broker?: Party | undefined;
  items: PricedItem[];
}

/** Why a line got what it got: the plan, and for a scheduled one the window and moment. */
export interface PricingReason {
  planId: string;
  planName: string;
  kind: 'discount' | 'bonus';
  value: number;
  posBase: boolean;
  window: ActiveWindow | null;
  matchedMoment: MatchedMoment | null;
}

/** One line's pricing: `value` is off each unit's price; each bonus id is one unit given. */
export interface LinePricing {
  itemId: string;
  type: string;
  value: number;
  bonusProductIds: string[];
  reasons: PricingReason[];
}

/** Null on the plan, or this value: a plan scoped elsewhere is not open here. */
const scoped = (column: AnyPgColumn, value?: string | null) =>
  value ? or(isNull(column), eq(column, value)) : isNull(column);

/** No teams on the plan, or this one among them. */
const inTeam = (column: AnyPgColumn, value?: string | null) =>
  value
    ? or(sql`cardinality(${column}) = 0`, arrayContains(column, [value]))
    : sql`cardinality(${column}) = 0`;

/** Plans open at a moment and place: no other dates, places or deal stages than these. */
export const openPlans = (query: {
  date: Date;
  branchId?: string | null | undefined;
  departmentId?: string | null | undefined;
  boardId?: string | null | undefined;
  pipelineId?: string | null | undefined;
  stageId?: string | null | undefined;
}): SQL | undefined =>
  and(
    eq(pricingPlans.status, 'active'),
    or(isNull(pricingPlans.startDate), lt(pricingPlans.startDate, query.date)),
    or(isNull(pricingPlans.endDate), gt(pricingPlans.endDate, query.date)),
    scoped(pricingPlans.boardId, query.boardId),
    scoped(pricingPlans.pipelineId, query.pipelineId),
    scoped(pricingPlans.stageId, query.stageId),
    inTeam(pricingPlans.branchIds, query.branchId),
    inTeam(pricingPlans.departmentIds, query.departmentId),
  );

const priorityOf = (rule: PrioritizeRule, conditionLines: boolean) =>
  rule === 'only'
    ? eq(pricingPlans.priority, 'posBase')
    : or(
        isNull(pricingPlans.priority),
        eq(pricingPlans.priority, 'public'),
        // Its condition discounts are the one part sync could not bake in.
        conditionLines
          ? and(
              eq(pricingPlans.priority, 'posBase'),
              sql`jsonb_array_length(${pricingPlans.conditionRules}) > 0`,
            )
          : undefined,
      );

/** The plans that may price the purchase, weakest first, and their fixed prices. */
const loadPlans = async (tx: Tx, query: PricingQuery) => {
  const plans = await tx
    .select()
    .from(pricingPlans)
    .where(
      and(
        openPlans({ ...query, date: query.date ?? new Date() }),
        priorityOf(
          query.prioritizeRule,
          query.items.some((item) => item.conditionCode),
        ),
      ),
    )
    .orderBy(
      sql`coalesce(${pricingPlans.priority}, '')`,
      asc(pricingPlans.value),
      asc(pricingPlans.id),
    );

  const fixedPlanIds = plans.filter((plan) => plan.type === 'fixed').map((plan) => plan.id);
  const productIds = query.items.map((item) => item.productId);

  const fixed =
    fixedPlanIds.length && productIds.length
      ? await tx
          .select({
            planId: pricingFixedValues.planId,
            productId: pricingFixedValues.productId,
            newPrice: pricingFixedValues.newPrice,
          })
          .from(pricingFixedValues)
          .where(
            and(
              inArray(pricingFixedValues.planId, fixedPlanIds),
              inArray(pricingFixedValues.productId, productIds),
            ),
          )
      : [];

  return {
    plans,
    fixedPrices: new Map(fixed.map((row) => [`${row.planId}:${row.productId}`, row.newPrice])),
  };
};

export type LoadedPlans = Awaited<ReturnType<typeof loadPlans>>;

/** Prices a purchase for the organisation: plans from its tables, the rest from core. */
export const checkPricing = async (orgId: string, query: PricingQuery) => {
  const loaded = await withOrg(orgId, (tx) => loadPlans(tx, query));

  return priceLines(loaded, query, pricingLookups(orgId));
};
