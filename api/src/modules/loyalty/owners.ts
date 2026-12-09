import { passCoreError } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { core } from '#/core.ts';
import type { OwnerType } from '#/db/schema/loyalty.ts';

/** Owners a name matches, per type, as many as core lists at once; a broader search should narrow the text. */
const OWNER_SEARCH_LIMIT = 100;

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
