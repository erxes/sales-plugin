import type { pricingPlans } from '#/db/schema/pricing.ts';
import type { ContactKind, PricingLookups } from './lookups.ts';

// Who a plan prices for: the buyer and the broker, each a customer, company or team member.
// A kind the plan names nothing for holds for anyone; one it names fails without that kind.

type Plan = typeof pricingPlans.$inferSelect;

/** The buyer or broker of a purchase. */
export interface Party {
  type: ContactKind;
  id: string;
}

interface Dimension {
  kind: ContactKind;
  ids: string[];
  tagIds: string[];
  excludeTagIds: string[];
  segmentIds: string[];
}

const dimensionsOf = (plan: Plan, broker: boolean): Dimension[] =>
  broker
    ? [
        {
          kind: 'customer',
          ids: plan.brokerCustomerIds,
          tagIds: plan.brokerCustomerTagIds,
          excludeTagIds: plan.brokerCustomerExcludeTagIds,
          segmentIds: plan.brokerCustomerSegmentIds,
        },
        {
          kind: 'company',
          ids: plan.brokerCompanyIds,
          tagIds: plan.brokerCompanyTagIds,
          excludeTagIds: plan.brokerCompanyExcludeTagIds,
          segmentIds: plan.brokerCompanySegmentIds,
        },
        { kind: 'user', ids: plan.brokerUserIds, tagIds: [], excludeTagIds: [], segmentIds: [] },
      ]
    : [
        {
          kind: 'customer',
          ids: plan.customerIds,
          tagIds: plan.customerTagIds,
          excludeTagIds: plan.customerExcludeTagIds,
          segmentIds: plan.customerSegmentIds,
        },
        {
          kind: 'company',
          ids: plan.companyIds,
          tagIds: plan.companyTagIds,
          excludeTagIds: plan.companyExcludeTagIds,
          segmentIds: plan.companySegmentIds,
        },
        { kind: 'user', ids: plan.userIds, tagIds: [], excludeTagIds: [], segmentIds: [] },
      ];

/**
 * An excluded tag refuses; with only exclusions everyone else holds; otherwise the party must
 * be named, carry a tag, or be in one of the views.
 */
const holds = async (dimension: Dimension, party: Party | undefined, lookups: PricingLookups) => {
  const { ids, tagIds, excludeTagIds, segmentIds } = dimension;

  if (!ids.length && !tagIds.length && !excludeTagIds.length && !segmentIds.length) return true;

  if (!party || party.type !== dimension.kind) return false;

  const tags =
    tagIds.length || excludeTagIds.length ? await lookups.tagsOf(party.type, party.id) : [];

  if (tags.some((tag) => excludeTagIds.includes(tag))) return false;

  if (!ids.length && !tagIds.length && !segmentIds.length) return true;

  if (ids.includes(party.id) || tags.some((tag) => tagIds.includes(tag))) return true;

  const inViews = await Promise.all(segmentIds.map((viewId) => lookups.inView(viewId, party.id)));

  return inViews.some(Boolean);
};

/** Whether the plan prices for this buyer and broker. */
export const planFor = async (
  plan: Plan,
  parties: { customer?: Party | undefined; broker?: Party | undefined },
  lookups: PricingLookups,
) => {
  const checks = await Promise.all([
    ...dimensionsOf(plan, false).map((dimension) => holds(dimension, parties.customer, lookups)),
    ...dimensionsOf(plan, true).map((dimension) => holds(dimension, parties.broker, lookups)),
  ]);

  return checks.every(Boolean);
};
