import { and, asc, eq, inArray, or } from 'drizzle-orm';
import type { Product } from '@erxes/core-contract';
import { withOrg } from '#/db/client.ts';
import { pricingFixedValues, pricingPlans } from '#/db/schema/pricing.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { pricingLookups } from './lookups.ts';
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

  if (base) return scope.filter((key) => key !== 'board' && key !== 'stage');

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
const discountFor = (plan: Plan, price: number, newPrice: number | undefined, unit: number) => {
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
  const { plans, fixed } = await withOrg(orgId, async (tx) => {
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

    const fixedIds = found.filter((plan) => plan.type === 'fixed').map((plan) => plan.id);

    return {
      plans: found,
      fixed: fixedIds.length
        ? await tx
            .select()
            .from(pricingFixedValues)
            .where(
              and(
                inArray(pricingFixedValues.planId, fixedIds),
                inArray(pricingFixedValues.productId, productIds),
              ),
            )
        : [],
    };
  });

  const lookups = pricingLookups(orgId);
  const unit = unitOf(await orgCurrency(orgId));
  const products: Map<string, Product> = await lookups.products(productIds);
  const newPrices = new Map(fixed.map((row) => [`${row.planId}:${row.productId}`, row.newPrice]));

  // A base plan prices a place; one without any is not a base price anywhere.
  const priced = plans.filter(
    (plan) =>
      plan.priority !== 'pipelineBase' ||
      plan.branchIds.length > 0 ||
      plan.departmentIds.length > 0 ||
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
          boardId: base ? null : plan.boardId,
          pipelineId: plan.pipelineId,
          stageId: base ? null : plan.stageId,
          conditions: conditionsOf(plan, base),
        },
      ];
    });
  });
};
