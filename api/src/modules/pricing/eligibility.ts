import type { pricingPlans } from '#/db/schema/pricing.ts';
import type { ContactKind, PricingLookups } from './lookups.ts';

// Who a plan prices for: the buyer and the broker, each a customer, company or team member. Per
// kind a plan names who holds (by id, tag or shared view) and which tags refuse.

type Plan = typeof pricingPlans.$inferSelect;

/** The buyer or broker of a purchase. */
export interface Party {
  type: ContactKind;
  id: string;
}

/** What a plan says of one kind of buyer or broker. */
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

/** Whether the dimension names who holds, rather than only who is refused. */
const names = (dimension: Dimension) =>
  dimension.ids.length > 0 || dimension.tagIds.length > 0 || dimension.segmentIds.length > 0;

/**
 * Whether a party passes what the plan says of buyers (or brokers). A tag excluded for the
 * party's kind refuses it. When the plan names who holds, of any kind, the party must be one of
 * those named for its own kind: by id, a tag, or a shared view. So "VIP customers" and "partner
 * companies" hold for either, and "anyone but banned customers" still holds for a company. No
 * party passes only when nobody is named.
 */
const partyHolds = async (
  dimensions: Dimension[],
  party: Party | undefined,
  lookups: PricingLookups,
) => {
  const named = dimensions.some(names);
  const own = party && dimensions.find((dimension) => dimension.kind === party.type);

  if (!party || !own) return !named;

  const tags =
    own.tagIds.length || own.excludeTagIds.length ? await lookups.tagsOf(party.type, party.id) : [];

  if (tags.some((tag) => own.excludeTagIds.includes(tag))) return false;

  if (!named) return true;

  if (!names(own)) return false;

  if (own.ids.includes(party.id) || tags.some((tag) => own.tagIds.includes(tag))) return true;

  const inViews = await Promise.all(
    own.segmentIds.map((viewId) => lookups.inView(viewId, party.id)),
  );

  return inViews.some(Boolean);
};

/** Whether the plan holds for this buyer and for this broker, each on its own. */
export const audienceHolds = async (
  plan: Plan,
  parties: { customer?: Party | undefined; broker?: Party | undefined },
  lookups: PricingLookups,
) => {
  const [buyer, broker] = await Promise.all([
    partyHolds(dimensionsOf(plan, false), parties.customer, lookups),
    partyHolds(dimensionsOf(plan, true), parties.broker, lookups),
  ]);

  return { buyer, broker };
};

/** Whether the plan prices for this buyer and broker. */
export const planFor = async (
  plan: Plan,
  parties: { customer?: Party | undefined; broker?: Party | undefined },
  lookups: PricingLookups,
) => {
  const { buyer, broker } = await audienceHolds(plan, parties, lookups);

  return buyer && broker;
};
