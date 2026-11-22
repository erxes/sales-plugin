import { passCoreError, type PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { loyaltyAccounts, loyaltyBalances, type OwnerType } from '#/db/schema/loyalty.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import type { AccountFilters } from './schemas.ts';

const ACCOUNT_NUMBER = /^\d{10}$/;

/** Owners a name matches, per type, as many as core lists at once; a broader search should narrow the text. */
const OWNER_SEARCH_LIMIT = 100;

/** The wallets an account holds a balance in, and each as `<wallet>:<tier>` (`none` without one). */
const heldWallets = sql`array(select ${loyaltyBalances.walletId} from ${loyaltyBalances} where ${loyaltyBalances.accountId} = ${loyaltyAccounts.id})`;
const heldTiers = sql`array(select ${loyaltyBalances.walletId} || ':' || coalesce(${loyaltyBalances.tier}, 'none') from ${loyaltyBalances} where ${loyaltyBalances.accountId} = ${loyaltyAccounts.id})`;

/** What the accounts' filter bar narrows by: `subject.<field>` as the UI names them. */
const accountFilterFields: ListFields = {
  'subject.number': { expr: loyaltyAccounts.number, type: 'text' },
  'subject.ownerType': { expr: loyaltyAccounts.ownerType, type: 'select' },
  'subject.status': { expr: loyaltyAccounts.status, type: 'select' },
  'subject.createdAt': { expr: loyaltyAccounts.createdAt, type: 'date' },
  'subject.walletId': { expr: heldWallets, type: 'select', array: true },
  'subject.tier': { expr: heldTiers, type: 'select', array: true },
};

const Found = z.object({ data: z.array(z.object({ id: z.string() })) });

/** The ids of owners of `type` whose name or contacts match, as core searches them. */
export const matchingOwners = async (orgId: string, type: OwnerType, search: string) => {
  const client = core.forOrg(orgId);
  const input = { search, limit: OWNER_SEARCH_LIMIT };

  const found =
    type === 'customer'
      ? await client.customers.list(input).catch(passCoreError('customers'))
      : type === 'company'
        ? await client.companies.list(input).catch(passCoreError('companies'))
        : await client.users.list(input).catch(passCoreError('team members'));

  return Found.parse(found).data.map(({ id }) => id);
};

/**
 * The search as a condition: a ten-digit account number, or the owners core matches. Core is
 * asked before the transaction opens.
 */
export const searchCondition = async (
  member: PluginMember,
  filters: z.infer<typeof AccountFilters>,
): Promise<SQL | undefined> => {
  const search = filters.search;

  if (!search) return undefined;

  if (ACCOUNT_NUMBER.test(search)) return eq(loyaltyAccounts.number, search);

  const types: OwnerType[] = filters.ownerType
    ? [filters.ownerType]
    : ['customer', 'company', 'user'];

  const matches = await Promise.all(
    types.map(async (type) => ({ type, ids: await matchingOwners(member.orgId, type, search) })),
  );

  const held = matches.filter(({ ids }) => ids.length);

  return held.length
    ? or(
        ...held.map(({ type, ids }) =>
          and(eq(loyaltyAccounts.ownerType, type), inArray(loyaltyAccounts.ownerId, ids)),
        ),
      )
    : sql`false`;
};

export const accountConditions = (
  member: PluginMember,
  filters: z.infer<typeof AccountFilters>,
  search: SQL | undefined,
) =>
  and(
    search,
    filters.ownerType ? eq(loyaltyAccounts.ownerType, filters.ownerType) : undefined,
    filters.status ? eq(loyaltyAccounts.status, filters.status) : undefined,
    compileListFilter(accountFilterFields, filters.filter, member.userId),
  );
