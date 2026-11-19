import { config } from '#/config.ts';
import type { ConditionRule, pricingPlans } from '#/db/schema/pricing.ts';
import type { LinePricing, LoadedPlans, PricingQuery, PricingReason } from './check.ts';
import { planFor } from './eligibility.ts';
import type { PricingLookups } from './lookups.ts';
import { allowedProducts } from './products.ts';
import {
  adjusted,
  discountOf,
  expiryOutcome,
  planOutcome,
  type PricedItem,
  priceOutcome,
  quantityOutcome,
  unitOf,
} from './rules.ts';
import { scheduleMatch } from './schedule.ts';

type ScheduleMatch = ReturnType<typeof scheduleMatch>;

// One purchase priced by the plans open for it: each plan in turn, weakest first, keeps the
// best discount on a line, except POS base plans, which add up.

type Plan = typeof pricingPlans.$inferSelect;

type Entry = Omit<LinePricing, 'itemId'>;

/** The plan's own discount on a line: its fixed price, or its type and value. */
const defaultDiscount = (
  plan: Plan,
  item: PricedItem,
  fixed: LoadedPlans['fixedPrices'],
  unit: number,
) => {
  if (plan.type === 'fixed') {
    const newPrice = fixed.get(`${plan.id}:${item.productId}`);

    return newPrice === undefined ? 0 : adjusted(item.price, item.price - newPrice, plan, unit);
  }

  return adjusted(item.price, discountOf(plan.type, plan.value, item.price), plan, unit);
};

/**
 * A condition's rule, which replaces the plan's discount and rules once the plan applies, so a
 * condition may give less too. `defaultValue` is the plan's own discount off `price`.
 */
const conditionOutcome = (
  rule: ConditionRule,
  plan: Plan,
  price: number,
  defaultValue: number,
  unit: number,
) => {
  if (rule.discountType === 'bonus') {
    return {
      type: 'bonus',
      value: 0,
      bonusProducts: rule.bonusProductId ? [rule.bonusProductId] : [],
    };
  }

  const discount =
    rule.discountType === 'default'
      ? defaultValue
      : discountOf(rule.discountType, rule.discountValue, price);

  return {
    type: rule.discountType === 'default' ? plan.type : rule.discountType,
    value: adjusted(price, discount, rule, unit),
    bonusProducts: [] as string[],
  };
};

type PlanReason = Omit<PricingReason, 'kind' | 'value'>;

/** POS base plans add up; of the others only the best one stands. */
const keepReason = (reasons: PricingReason[], reason: PricingReason) =>
  reason.posBase
    ? [...reasons, reason]
    : [...reasons.filter((each) => each.posBase || each.kind !== reason.kind), reason];

const record = (
  entry: Entry,
  outcome: { type: string; value: number; bonusProducts: string[] },
  posBase: boolean,
  reason: PlanReason,
) => {
  if (outcome.type === 'bonus') {
    entry.bonusProductIds = posBase
      ? [...entry.bonusProductIds, ...outcome.bonusProducts]
      : outcome.bonusProducts;

    if (outcome.bonusProducts.length) {
      entry.reasons = keepReason(entry.reasons, { ...reason, kind: 'bonus', value: 0 });
    }

    return;
  }

  const { value } = outcome;

  // Base adjustments may be negative: the price may rise.
  if (posBase) {
    entry.type = outcome.type;
    entry.value += value;
    entry.reasons = keepReason(entry.reasons, { ...reason, kind: 'discount', value });
  } else if ((value > 0 && entry.value < value) || (value < 0 && entry.value > value)) {
    entry.type = outcome.type;
    entry.value = value;
    entry.reasons = keepReason(entry.reasons, { ...reason, kind: 'discount', value });
  }
};

/** A bundle's discount is shared by the times the whole bundle was bought. */
const shareBundle = (plan: Plan, applied: PricedItem[], result: Map<string, Entry>) => {
  if (plan.applyType !== 'bundle' || !applied.length) return;

  const times = Math.min(...applied.map((item) => item.quantity));
  const share = (value: number, quantity: number) => Math.floor((value / quantity) * times);

  for (const item of applied) {
    const entry = result.get(item.itemId);

    if (!entry || entry.type === 'bonus') continue;

    entry.value = share(entry.value, item.quantity);
    entry.reasons = entry.reasons.map((reason) =>
      reason.planId === plan.id && reason.kind === 'discount'
        ? { ...reason, value: share(reason.value, item.quantity) }
        : reason,
    );
  }
};

interface PlanRun {
  query: PricingQuery;
  fixedPrices: LoadedPlans['fixedPrices'];
  /** Core's prices of the lines sold under a condition, before a POS baked plans in. */
  corePrices: Map<string, number>;
  result: Map<string, Entry>;
  unit: number;
  now: Date;
}

/** Records what one plan gives each of its lines. */
const runPlan = (plan: Plan, allowed: Set<string>, reason: PlanReason, run: PlanRun) => {
  const { query, unit } = run;
  const posBase = plan.priority === 'posBase';
  // POS sync baked this plan into the prices; only its condition discounts are left.
  const bakedAtSync = query.prioritizeRule === 'exclude' && posBase;
  const applied: PricedItem[] = [];

  for (const item of query.items.filter((each) => allowed.has(each.productId))) {
    const entry = run.result.get(item.itemId);

    const rule = item.conditionCode
      ? plan.conditionRules.find((each) => each.conditionCode === item.conditionCode)
      : undefined;

    if (!entry || (bakedAtSync && !rule)) continue;

    if (bakedAtSync && rule) {
      // Measured on core's price, with the difference sync baked in as the plan's discount.
      const basePrice = run.corePrices.get(item.productId) ?? item.price;
      const baked = basePrice - item.price;
      const outcome = conditionOutcome(rule, plan, basePrice, baked, unit);

      if (outcome.type === 'bonus') {
        // The bonus replaces the discount sync baked into the price.
        record(entry, { type: plan.type, value: -baked, bonusProducts: [] }, posBase, reason);
        record(entry, outcome, posBase, reason);
      } else {
        record(entry, { ...outcome, value: outcome.value - baked }, posBase, reason);
      }

      applied.push(item);
      continue;
    }

    const defaultValue = defaultDiscount(plan, item, run.fixedPrices, unit);

    const outcome = planOutcome(
      plan,
      [
        priceOutcome(plan.priceRules, item, query.totalAmount, defaultValue, unit),
        quantityOutcome(plan.quantityRules, item, defaultValue, unit),
        expiryOutcome(plan.expiryRules, item, defaultValue, unit, run.now),
      ],
      defaultValue,
    );

    if (!outcome) continue;

    record(
      entry,
      rule ? conditionOutcome(rule, plan, item.price, defaultValue, unit) : outcome,
      posBase,
      reason,
    );
    applied.push(item);
  }

  shareBundle(plan, applied, run.result);
};

/**
 * Prices the purchase's lines with the loaded plans. Core is asked first, for every plan at
 * once: who the plan is for, which products it prices, and the prices before POS sync.
 */
export const priceLines = async (
  { plans, fixedPrices }: LoadedPlans,
  query: PricingQuery,
  lookups: PricingLookups,
  now = new Date(),
): Promise<LinePricing[]> => {
  const checkout = query.date ?? now;
  const productIds = query.items.map((item) => item.productId);

  const conditionIds = query.items
    .filter((item) => item.conditionCode)
    .map((item) => item.productId);

  const scheduled = plans.flatMap((plan): { plan: Plan; match: ScheduleMatch }[] => {
    if (!plan.activeWindows.length) return [{ plan, match: null }];

    const match = scheduleMatch(
      plan,
      { checkout, orderCreated: query.orderCreatedAt },
      config.timeZone,
    );

    return match ? [{ plan, match }] : [];
  });

  const bakes = query.prioritizeRule === 'exclude' && conditionIds.length > 0;

  const [open, coreProducts] = await Promise.all([
    Promise.all(
      scheduled.map(async ({ plan, match }) => ({
        plan,
        match,
        allowed: (await planFor(plan, query, lookups))
          ? new Set(await allowedProducts(plan, productIds, lookups))
          : null,
      })),
    ),
    bakes && plans.some((plan) => plan.priority === 'posBase')
      ? lookups.products(conditionIds)
      : Promise.resolve(new Map<string, { price: number }>()),
  ]);

  const run: PlanRun = {
    query,
    fixedPrices,
    corePrices: new Map([...coreProducts].map(([id, product]) => [id, product.price])),
    result: new Map(
      query.items.map((item) => [
        item.itemId,
        { type: '', value: 0, bonusProductIds: [], reasons: [] },
      ]),
    ),
    unit: unitOf(query.currency),
    now,
  };

  for (const { plan, match, allowed } of open) {
    if (!allowed) continue;

    runPlan(
      plan,
      allowed,
      {
        planId: plan.id,
        planName: plan.name,
        posBase: plan.priority === 'posBase',
        window: match?.window ?? null,
        matchedMoment: match?.moment ?? null,
      },
      run,
    );
  }

  return [...run.result].map(([itemId, entry]) => ({ itemId, ...entry }));
};
