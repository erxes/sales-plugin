import type { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { taxpayerUrl } from '#/modules/ebarimt/config.ts';
import { findCompany } from '#/modules/ebarimt/posapi.ts';
import type { CompanyLookup } from '#/modules/ebarimt/schemas.ts';
import type { PosRef } from './config.ts';
import type { PosBuyerCreate, PosBuyerSearch } from './schemas.ts';

// The till finds the buyer among core's contacts, or adds a customer, through `/pos-client/buyers`.

const SEARCH_LIMIT = 20;

const nameOf = (person: { firstName: string | null; lastName: string | null }) =>
  [person.firstName, person.lastName].filter(Boolean).join(' ');

/** Customers or companies whose name, phone, email or code matches, as the till lists them. */
export const searchBuyers = async ({ orgId }: PosRef, input: z.infer<typeof PosBuyerSearch>) => {
  const contacts = core.forOrg(orgId);

  if (input.kind === 'company') {
    const { data } = await contacts.companies.list({ search: input.search, limit: SEARCH_LIMIT });

    return data.map((company) => ({
      id: company.id,
      kind: 'company' as const,
      name: company.primaryName,
      phone: company.primaryPhone,
      email: company.primaryEmail,
      code: company.code,
    }));
  }

  const { data } = await contacts.customers.list({ search: input.search, limit: SEARCH_LIMIT });

  return data.map((customer) => ({
    id: customer.id,
    kind: 'customer' as const,
    name: nameOf(customer) || customer.primaryPhone || customer.primaryEmail || '',
    phone: customer.primaryPhone,
    email: customer.primaryEmail,
    code: customer.code,
  }));
};

/** The customer with this phone or email, made if core has none. */
export const createBuyer = async ({ orgId }: PosRef, input: z.infer<typeof PosBuyerCreate>) => {
  const { customer } = await core.forOrg(orgId).customers.findOrCreate({
    ...input,
    state: 'customer',
    source: 'pos',
  });

  return {
    id: customer.id,
    kind: 'customer' as const,
    name: nameOf(customer) || customer.primaryPhone || customer.primaryEmail || '',
    phone: customer.primaryPhone,
    email: customer.primaryEmail,
    code: customer.code,
  };
};

/** A company's tax number and name for its receipt, asked of the organisation's tax office. */
export const findBuyerCompany = async ({ orgId }: PosRef, input: z.infer<typeof CompanyLookup>) =>
  findCompany(await withOrg(orgId, taxpayerUrl), input.no);
