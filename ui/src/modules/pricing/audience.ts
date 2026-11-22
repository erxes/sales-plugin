// Who a plan prices for, list by list: the buyer and the broker, each a customer, company or
// team member, named by id, by shared view or by tag, or refused by tag. Every list is a column
// of the plan (`api/src/modules/pricing/eligibility.ts` reads them).

export type Party = 'buyer' | 'broker';

export type Kind = 'customer' | 'company' | 'user';

export type How = 'ids' | 'views' | 'tags' | 'exclude';

/** Every audience list of a plan, in the order its conditions show. */
export const AUDIENCE = [
  { field: 'customerIds', party: 'buyer', kind: 'customer', how: 'ids' },
  { field: 'customerSegmentIds', party: 'buyer', kind: 'customer', how: 'views' },
  { field: 'customerTagIds', party: 'buyer', kind: 'customer', how: 'tags' },
  { field: 'customerExcludeTagIds', party: 'buyer', kind: 'customer', how: 'exclude' },
  { field: 'companyIds', party: 'buyer', kind: 'company', how: 'ids' },
  { field: 'companySegmentIds', party: 'buyer', kind: 'company', how: 'views' },
  { field: 'companyTagIds', party: 'buyer', kind: 'company', how: 'tags' },
  { field: 'companyExcludeTagIds', party: 'buyer', kind: 'company', how: 'exclude' },
  { field: 'userIds', party: 'buyer', kind: 'user', how: 'ids' },
  { field: 'brokerCustomerIds', party: 'broker', kind: 'customer', how: 'ids' },
  { field: 'brokerCustomerSegmentIds', party: 'broker', kind: 'customer', how: 'views' },
  { field: 'brokerCustomerTagIds', party: 'broker', kind: 'customer', how: 'tags' },
  { field: 'brokerCustomerExcludeTagIds', party: 'broker', kind: 'customer', how: 'exclude' },
  { field: 'brokerCompanyIds', party: 'broker', kind: 'company', how: 'ids' },
  { field: 'brokerCompanySegmentIds', party: 'broker', kind: 'company', how: 'views' },
  { field: 'brokerCompanyTagIds', party: 'broker', kind: 'company', how: 'tags' },
  { field: 'brokerCompanyExcludeTagIds', party: 'broker', kind: 'company', how: 'exclude' },
  { field: 'brokerUserIds', party: 'broker', kind: 'user', how: 'ids' },
] as const satisfies readonly { field: string; party: Party; kind: Kind; how: How }[];

export type AudienceList = (typeof AUDIENCE)[number];

export type AudienceField = AudienceList['field'];

export const AUDIENCE_LISTS: AudienceField[] = AUDIENCE.map((list) => list.field);
