import { and, asc, eq, inArray, isNull, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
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

/** One side of a place: a value, or a column or expression holding one. */
type At = SQLWrapper | string | null | undefined;

/** A value as a typed parameter, so Postgres knows it even when it is null. */
const valueOf = (at: At): SQLWrapper =>
  typeof at === 'string' || at === null || at === undefined ? sql`${at ?? null}::text` : at;

/** Where a plan holds: its board, pipeline and stage, and its branches and departments. */
export interface PlanPlace {
  boardId: At;
  pipelineId: At;
  stageId: At;
  /** A `text[]`: empty holds in any team. */
  branchIds: SQLWrapper;
  departmentIds: SQLWrapper;
}

/** Where a purchase is made: a deal's board, pipeline and stage, and the branch and department. */
export interface SalePlace {
  boardId?: At;
  pipelineId?: At;
  stageId?: At;
  branchId?: At;
  departmentId?: At;
}

/** Null on the plan, or the sale's: a plan scoped elsewhere is not open here. */
const scoped = (plan: At, at: At) =>
  sql<boolean>`(${valueOf(plan)} is null or ${valueOf(plan)} = ${valueOf(at)})`;

/** No teams on the plan, or the sale's among them. */
const inTeam = (plan: SQLWrapper, at: At) =>
  sql<boolean>`(cardinality(${plan}) = 0 or ${valueOf(at)} = any(${plan}))`;

/**
 * Whether a plan holds at a place. Either side may be columns: a plan's row against a sale's
 * values, or a plan being edited against the places a POS is in.
 */
export const holdsAt = (plan: PlanPlace, at: SalePlace) =>
  sql<boolean>`(${scoped(plan.boardId, at.boardId)} and ${scoped(plan.pipelineId, at.pipelineId)} and ${scoped(plan.stageId, at.stageId)} and ${inTeam(plan.branchIds, at.branchId)} and ${inTeam(plan.departmentIds, at.departmentId)})`;

/** A saved plan's places. */
export const savedPlace: PlanPlace = {
  boardId: pricingPlans.boardId,
  pipelineId: pricingPlans.pipelineId,
  stageId: pricingPlans.stageId,
  branchIds: pricingPlans.branchIds,
  departmentIds: pricingPlans.departmentIds,
};

/** Open at the moment: no start, or one before it, and no end, or one after it. */
export const openOn = (date: Date) => {
  const at = sql`${date.toISOString()}::timestamptz`;

  return sql<boolean>`((${pricingPlans.startDate} is null or ${pricingPlans.startDate} < ${at}) and (${pricingPlans.endDate} is null or ${pricingPlans.endDate} > ${at}))`;
};

/** Plans open at a moment and place: active, and no other dates, places or deal stages. */
export const openPlans = (query: SalePlace & { date: Date }): SQL | undefined =>
  and(eq(pricingPlans.status, 'active'), openOn(query.date), holdsAt(savedPlace, query));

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
export const loadPlans = async (tx: Tx, query: PricingQuery) => {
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
