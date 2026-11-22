import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Product } from '@erxes/core-contract';
import { type Tx, withOrg } from '#/db/client.ts';
import { pricingFixedValues, pricingPlans } from '#/db/schema/pricing.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { openPlans, type SalePlace } from './check.ts';
import { type PricingLookups, pricingLookups } from './lookups.ts';
import { allowedProducts } from './products.ts';
import { adjusted, discountOf, unitOf } from './rules.ts';

// The prices products show: public plans for anyone, pipeline base plans where their branch,
// department or pipeline is. Core keeps no discounts on its products, so sales works them out
// when asked instead of writing them there.

type Plan = typeof pricingPlans.$inferSelect;

/** `[key]` when any of the settings is set. */
const named = (key: string, ...lists: (string[] | string | null)[]) =>
  lists.some((list) => (Array.isArray(list) ? list.length > 0 : Boolean(list))) ? [key] : [];

/** What the discount depends on besides the product: each a plan setting that must hold. */
const conditionsOf = (plan: Plan, base: boolean) => {
  const scope = [
    ...named('branch', plan.branchIds),
    ...named('department', plan.departmentIds),
    ...named('board', plan.boardId),
    ...named('pipeline', plan.pipelineId),
    ...named('stage', plan.stageId),
  ];

  if (base) return scope.filter((key) => key !== 'stage');

  return [
    ...scope,
    ...named(
      'customer',
      plan.customerIds,
      plan.customerTagIds,
      plan.customerExcludeTagIds,
      plan.customerSegmentIds,
    ),
    ...named(
      'company',
      plan.companyIds,
      plan.companyTagIds,
      plan.companyExcludeTagIds,
      plan.companySegmentIds,
    ),
    ...named('user', plan.userIds),
    ...named(
      'brokerCustomer',
      plan.brokerCustomerIds,
      plan.brokerCustomerTagIds,
      plan.brokerCustomerExcludeTagIds,
      plan.brokerCustomerSegmentIds,
    ),
    ...named(
      'brokerCompany',
      plan.brokerCompanyIds,
      plan.brokerCompanyTagIds,
      plan.brokerCompanyExcludeTagIds,
      plan.brokerCompanySegmentIds,
    ),
    ...named('brokerUser', plan.brokerUserIds),
    ...(plan.quantityRules.length ? ['quantity'] : []),
    ...(plan.priceRules.length ? ['price'] : []),
    ...(plan.expiryRules.length ? ['expiry'] : []),
    ...(plan.startDate || plan.endDate ? ['date'] : []),
    ...(plan.activeWindows.length ? ['schedule'] : []),
  ];
};

/**
 * The plan's discount on a product's price: its own, or the most one of its rule lists gives
 * when that is more (a rule list where nothing discounts leaves no discount at all).
 */
export const discountFor = (
  plan: Plan,
  price: number,
  newPrice: number | undefined,
  unit: number,
) => {
  const own =
    plan.type === 'fixed'
      ? newPrice === undefined
        ? 0
        : adjusted(price, price - newPrice, plan, unit)
      : adjusted(price, discountOf(plan.type, plan.value, price), plan, unit);

  if (price <= 0 || own === 0) return 0;

  let best = 0;

  for (const rules of [plan.priceRules, plan.quantityRules, plan.expiryRules]) {
    if (!rules.length) continue;

    const most = Math.max(
      0,
      ...rules.map((rule) => {
        if (rule.discountType === 'bonus') return 0;

        if (rule.discountType === 'default') return own;

        return adjusted(
          price,
          discountOf(rule.discountType, rule.discountValue, price),
          rule,
          unit,
        );
      }),
    );

    if (most <= 0) return 0;

    best = Math.max(best, most);
  }

  return best || own;
};

/** Public and pipeline base discounts on the products, as they stand now. */
export const productDiscounts = async (orgId: string, productIds: string[]) => {
  const { plans, newPrices } = await withOrg(orgId, async (tx) => {
    const found = await tx
      .select()
      .from(pricingPlans)
      .where(
        and(
          eq(pricingPlans.status, 'active'),
          or(eq(pricingPlans.priority, 'public'), eq(pricingPlans.priority, 'pipelineBase')),
        ),
      )
      .orderBy(asc(pricingPlans.value), asc(pricingPlans.id));

    return { plans: found, newPrices: await fixedPricesOf(tx, found, productIds) };
  });

  const lookups = pricingLookups(orgId);
  const unit = unitOf(await orgCurrency(orgId));
  const products: Map<string, Product> = await lookups.products(productIds);

  // A base plan prices a place; one without any is not a base price anywhere.
  const priced = plans.filter(
    (plan) =>
      plan.priority !== 'pipelineBase' ||
      plan.branchIds.length > 0 ||
      plan.departmentIds.length > 0 ||
      Boolean(plan.boardId) ||
      Boolean(plan.pipelineId),
  );

  const allowed = await Promise.all(
    priced.map((plan) => allowedProducts(plan, productIds, lookups)),
  );

  return priced.flatMap((plan, index) => {
    const base = plan.priority === 'pipelineBase';

    return (allowed[index] ?? []).flatMap((productId) => {
      const price = products.get(productId)?.price ?? 0;
      const discount = discountFor(plan, price, newPrices.get(`${plan.id}:${productId}`), unit);

      if (discount === 0) return [];

      return [
        {
          productId,
          planId: plan.id,
          planName: plan.name,
          base,
          price,
          discount,
          discountPercent: (discount / price) * 100,
          branchIds: plan.branchIds,
          departmentIds: plan.departmentIds,
          boardId: plan.boardId,
          pipelineId: plan.pipelineId,
          stageId: base ? null : plan.stageId,
          conditions: conditionsOf(plan, base),
        },
      ];
    });
  });
};

/** Where a deal sells: its board and pipeline, and its first branch and department. */
export interface DealPlace {
  boardId: string;
  pipelineId: string;
  branchId?: string | null | undefined;
  departmentId?: string | null | undefined;
}

/** Fixed prices of the plans for the products, by `planId:productId`. */
const fixedPricesOf = async (tx: Tx, plans: Plan[], productIds: string[]) => {
  const fixedIds = plans.filter((plan) => plan.type === 'fixed').map((plan) => plan.id);

  const rows =
    fixedIds.length && productIds.length
      ? await tx
          .select({
            planId: pricingFixedValues.planId,
            productId: pricingFixedValues.productId,
            newPrice: pricingFixedValues.newPrice,
          })
          .from(pricingFixedValues)
          .where(
            and(
              inArray(pricingFixedValues.planId, fixedIds),
              inArray(pricingFixedValues.productId, productIds),
            ),
          )
      : [];

  return new Map(rows.map((row) => [`${row.planId}:${row.productId}`, row.newPrice]));
};

/**
 * The pipeline base plans open where a deal is, now or at `date`, with their fixed prices for
 * the products. A base plan that names no place is a base price nowhere.
 */
export const loadBasePlans = async (
  tx: Tx,
  place: SalePlace,
  productIds: string[],
  date = new Date(),
) => {
  const plans = await tx
    .select()
    .from(pricingPlans)
    .where(
      and(
        openPlans({ ...place, date }),
        eq(pricingPlans.priority, 'pipelineBase'),
        or(
          sql`cardinality(${pricingPlans.branchIds}) > 0`,
          sql`cardinality(${pricingPlans.departmentIds}) > 0`,
          isNotNull(pricingPlans.boardId),
          isNotNull(pricingPlans.pipelineId),
        ),
      ),
    )
    .orderBy(asc(pricingPlans.value), asc(pricingPlans.id));

  return { plans, fixedPrices: await fixedPricesOf(tx, plans, productIds) };
};

export type BasePlans = Awaited<ReturnType<typeof loadBasePlans>>;

/**
 * Each product's base price: the most a base plan takes off its price, or adds when the plan
 * prices it higher. Only products priced in the organisation's currency, which plans are in.
 */
export const baseDiscounts = async (
  { plans, fixedPrices }: BasePlans,
  products: Map<string, Product>,
  lookups: PricingLookups,
  currency: string,
) => {
  const unit = unitOf(currency);
  const priced = [...products.values()].filter((product) => product.currency === currency);
  const ids = priced.map((product) => product.id);
  const allowed = await Promise.all(plans.map((plan) => allowedProducts(plan, ids, lookups)));
  const best = new Map<string, { discount: number; plan: Plan }>();

  for (const [index, plan] of plans.entries()) {
    for (const productId of allowed[index] ?? []) {
      const product = products.get(productId);

      const discount = product
        ? discountFor(plan, product.price, fixedPrices.get(`${plan.id}:${productId}`), unit)
        : 0;

      const top = best.get(productId);

      if (discount !== 0 && (!top || discount > top.discount)) {
        best.set(productId, { discount, plan });
      }
    }
  }

  return best;
};

/** The products at their base price where a deal is: a deal line takes this price. */
export const withBasePrices = async (
  orgId: string,
  place: DealPlace,
  products: Map<string, Product>,
): Promise<Map<string, Product>> => {
  if (!products.size) return products;

  const [loaded, currency] = await Promise.all([
    withOrg(orgId, (tx) => loadBasePlans(tx, place, [...products.keys()])),
    orgCurrency(orgId),
  ]);

  if (!loaded.plans.length) return products;

  const best = await baseDiscounts(loaded, products, pricingLookups(orgId), currency);

  return new Map(
    [...products].map(([id, product]) => {
      const base = best.get(id);

      return [
        id,
        base ? { ...product, price: Math.max(0, product.price - base.discount) } : product,
      ];
    }),
  );
};
