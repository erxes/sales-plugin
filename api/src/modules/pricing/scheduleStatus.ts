import { and, sql } from 'drizzle-orm';
import { config } from '#/config.ts';
import { withOrg } from '#/db/client.ts';
import { pricingPlans } from '#/db/schema/pricing.ts';
import { openPlans } from './check.ts';
import { planFor, type Party } from './eligibility.ts';
import { pricingLookups } from './lookups.ts';
import { allowedProducts } from './products.ts';
import { scheduleMatch, scheduleTimes } from './schedule.ts';

/**
 * The scheduled plans that would price these products for this buyer, and where each stands
 * in its schedule: what a cashier needs to say why a line is or is not discounted.
 */
export const scheduleStatus = async (
  orgId: string,
  query: {
    productIds: string[];
    branchId?: string | undefined;
    departmentId?: string | undefined;
    customer?: Party | undefined;
    checkout?: Date | undefined;
    orderCreatedAt?: Date | undefined;
  },
) => {
  if (!query.productIds.length) return [];

  const checkout = query.checkout ?? new Date();

  const plans = await withOrg(orgId, (tx) =>
    tx
      .select()
      .from(pricingPlans)
      .where(
        and(
          openPlans({ ...query, date: checkout }),
          sql`jsonb_array_length(${pricingPlans.activeWindows}) > 0`,
        ),
      ),
  );

  const lookups = pricingLookups(orgId);

  const priced = await Promise.all(
    plans.map(async (plan) =>
      (await planFor(plan, { customer: query.customer }, lookups)) &&
      (await allowedProducts(plan, query.productIds, lookups)).length > 0
        ? [plan]
        : [],
    ),
  );

  return priced.flat().map((plan) => {
    const match = scheduleMatch(
      plan,
      { checkout, orderCreated: query.orderCreatedAt },
      config.timeZone,
    );

    const times = scheduleTimes(plan, checkout, config.timeZone);

    return {
      planId: plan.id,
      planName: plan.name,
      scheduleMoment: plan.scheduleMoment,
      active: Boolean(match),
      matchedMoment: match?.moment ?? null,
      /** The window the purchase matched, or the one open now. */
      window: match?.window ?? times.current?.window ?? null,
      /** Open now: when its window closes. */
      endsAt: times.current?.endsAt ?? null,
      /** The next window start. */
      startsAt: times.startsAt,
      /** A window that closed earlier today. */
      endedAt: times.endedAt,
    };
  });
};
