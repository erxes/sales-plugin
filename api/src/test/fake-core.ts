import { randomUUID } from 'node:crypto';
import type { Company, Customer, ProductWithValues, ProductCategory } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { blankCustomer } from './fake-customer.ts';
import { productCategories } from './fake-categories.ts';
import { fakeEbarimt } from './fake-ebarimt.ts';
import type { Owner } from './fake-loyalty.ts';
import { mergeAccounts } from './fake-loyalty-merge.ts';
import { fakeLoyalty } from './fake-loyalty-reads.ts';
import { fakePayments } from './fake-payments.ts';
import { fakeExchangeRates } from './fake-rates.ts';
import { type ProductFields, productFieldsOf, products, renameFieldOf } from './fake-products.ts';
import { fakeDataValues } from './fake-fields.ts';
import { fakeUnits } from './fake-units.ts';
import {
  assertListLimit,
  type ContactQuery,
  contactPage,
  fakeViews,
  putView,
} from './fake-views.ts';

/**
 * Core's catalog and customers in memory, per organisation: what the plugin
 * calls through `core.forOrg(orgId)`. Tests swap it in with
 * `vi.mock('#/core.ts', ...)` (see `mockCore`).
 */
interface OrgData {
  products: Map<string, ProductWithValues>;
  categories: Map<string, ProductCategory>;
  productFields: Map<string, string>;
  customers: Map<string, Customer>;
  companies: Map<string, FakeCompany>;
  /** Every `customers.update` and `companies.update` the plugin made, oldest first. */
  contactUpdates: { type: 'customer' | 'company'; id: string; state?: string }[];
  /** While set, every customer and company call fails with it: core down, or refusing. */
  contactsError: ORPCError<string, unknown> | null;
  /** While set, the organisation's own record fails too: core down for everything. */
  organizationDown: boolean;
  /** Team members' emails by id. */
  users: Map<string, string | null>;
  /** How often the plugin read the catalog: product lookups and category lists. */
  catalogReads: { lookups: number; categoryLists: number };
}

type FakeCompany = Pick<
  Company,
  'id' | 'primaryName' | 'primaryPhone' | 'primaryEmail' | 'code' | 'state' | 'tagIds'
>;

/** A fake company has no phone or email. */
const NO_REACH = { primaryPhone: null, primaryEmail: null };

const orgs = new Map<string, OrgData>();

const dataOf = (orgId: string) => {
  let data = orgs.get(orgId);

  if (!data) {
    data = {
      products: new Map(),
      categories: new Map(),
      productFields: new Map(),
      customers: new Map(),
      companies: new Map(),
      contactUpdates: [],
      contactsError: null,
      organizationDown: false,
      users: new Map(),
      catalogReads: { lookups: 0, categoryLists: 0 },
    };
    orgs.set(orgId, data);
  }

  return data;
};

const assertUp = (data: OrgData) => {
  if (data.contactsError) throw data.contactsError;
};

const matches = (search: string, ...values: (string | null | undefined)[]) =>
  values.some((value) => value?.toLowerCase().includes(search.toLowerCase()));

const customers = (data: OrgData) => ({
  list: async (query: ContactQuery) => {
    assertUp(data);

    return contactPage([...data.customers.values()], query, (customer) => [
      customer.firstName,
      customer.lastName,
      customer.primaryEmail,
      customer.primaryPhone,
    ]);
  },
  get: async ({ id }: { id: string }) => {
    assertUp(data);

    const customer = data.customers.get(id);

    if (!customer) throw new ORPCError('NOT_FOUND', { status: 404 });

    return customer;
  },
  findOrCreate: async (input: {
    primaryPhone?: string;
    primaryEmail?: string;
    firstName?: string;
    lastName?: string;
  }) => {
    const found = [...data.customers.values()].find(
      (customer) =>
        (input.primaryPhone && customer.primaryPhone === input.primaryPhone) ||
        (input.primaryEmail && customer.primaryEmail === input.primaryEmail),
    );

    if (found) return { customer: found, created: false };

    const customer = blankCustomer({
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      primaryPhone: input.primaryPhone ?? null,
      primaryEmail: input.primaryEmail ?? null,
    });

    data.customers.set(customer.id, customer);

    return { customer, created: true };
  },
  update: async ({ id, state }: { id: string; state?: Customer['state'] }) => {
    assertUp(data);
    data.contactUpdates.push({ type: 'customer', id, state });

    const customer = data.customers.get(id);

    if (!customer) throw new ORPCError('NOT_FOUND', { status: 404 });

    const updated = { ...customer, ...(state && { state }), updatedAt: new Date().toISOString() };

    data.customers.set(id, updated);

    return updated;
  },
});

const companies = (data: OrgData) => ({
  list: async (query: ContactQuery) => {
    assertUp(data);

    return contactPage([...data.companies.values()], query, (company) => [company.primaryName]);
  },
  get: async ({ id }: { id: string }) => {
    assertUp(data);

    const company = data.companies.get(id);

    if (!company) throw new ORPCError('NOT_FOUND', { status: 404 });

    return company;
  },
  update: async ({ id, state }: { id: string; state?: FakeCompany['state'] }) => {
    assertUp(data);
    data.contactUpdates.push({ type: 'company', id, state });

    const company = data.companies.get(id);

    if (!company) throw new ORPCError('NOT_FOUND', { status: 404 });

    const updated = { ...company, ...(state && { state }) };

    data.companies.set(id, updated);

    return updated;
  },
});

export const fakeCore = {
  forOrg: (orgId: string) => {
    const data = dataOf(orgId);

    return {
      products: products(data),
      productCategories: productCategories(data),
      customers: customers(data),
      companies: companies(data),
      units: fakeUnits(orgId),
      views: fakeViews(orgId),
      payments: fakePayments(orgId),
      ebarimt: fakeEbarimt(orgId),
      exchangeRates: fakeExchangeRates(orgId),
      dataValues: fakeDataValues(orgId),
      dataFields: productFieldsOf(data),
      ...fakeLoyalty(orgId, (owner) => hasOwner(data, owner)),
      users: {
        list: async ({ search = '', limit }: { search?: string; limit?: number }) => {
          assertListLimit(limit);

          return {
            data: [...data.users.entries()]
              .filter(([, email]) => matches(search, email))
              .map(([id, email]) => ({ id, email })),
          };
        },
        get: async ({ id }: { id: string }) => {
          const email = data.users.get(id);

          if (email === undefined) throw new ORPCError('NOT_FOUND', { status: 404 });

          return { id, email };
        },
      },
      organizations: {
        current: async () => {
          if (data.organizationDown) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

          return { id: orgId, name: orgId, country: 'MN', currency: 'MNT', timezone: 'UTC' };
        },
      },
    };
  },
  registerManifest: async () => ({ ok: true as const, warnings: [] }),
  signal: async () => ({ ok: true as const }),
};

/** Whether core has the owner: a customer, company or team member. */
const hasOwner = (data: OrgData, owner: Owner) =>
  owner.ownerType === 'customer'
    ? data.customers.has(owner.ownerId)
    : owner.ownerType === 'company'
      ? data.companies.has(owner.ownerId)
      : data.users.has(owner.ownerId);

/**
 * Merges customers or companies in core, as a member merging them there would: the others are
 * gone, and their loyalty moves to the kept one (`fake-loyalty-merge.ts`). Core then tells
 * plugins with `core.<type>.merged`, which a test delivers.
 */
export const mergeContacts = (
  orgId: string,
  type: 'customer' | 'company',
  keepId: string,
  otherIds: string[],
) => {
  for (const id of otherIds) removeContact(orgId, type, id);

  mergeAccounts(orgId, type, keepId, otherIds);
};

/** Puts a customer in core, as if someone had added it there. */
export const addCustomer = (orgId: string, fields: Partial<Customer>) => {
  const customer = blankCustomer(fields);

  dataOf(orgId).customers.set(customer.id, customer);

  return customer;
};

/** Changes a customer in core, as a member editing it there would. */
export const editCustomer = (orgId: string, id: string, fields: Partial<Customer>) => {
  const data = dataOf(orgId);
  const customer = data.customers.get(id);

  if (!customer) throw new Error(`no customer ${id}`);

  const updated = { ...customer, ...fields, updatedAt: new Date(Date.now() + 1000).toISOString() };

  data.customers.set(id, updated);

  return updated;
};

/** Deletes a customer or company in core, as a member removing it there would. */
export const removeContact = (orgId: string, type: 'customer' | 'company', id: string) => {
  const data = dataOf(orgId);

  if (type === 'customer') data.customers.delete(id);
  else data.companies.delete(id);
};

/** Puts a company in core; `code` is its registration number. */
export const addCompany = (
  orgId: string,
  primaryName: string,
  code: string | null = null,
  state: FakeCompany['state'] = 'customer',
  tagIds: string[] = [],
) => {
  const company: FakeCompany = { id: randomUUID(), primaryName, code, state, tagIds, ...NO_REACH };

  dataOf(orgId).companies.set(company.id, company);

  return company;
};

/** Puts a product category in core. */
export const addCategory = (orgId: string, name: string, parentId?: string) =>
  productCategories(dataOf(orgId)).create({ name, parentId });

/** Adds a Data Extensions field to core's products; answers its id. */
export const addProductField = (orgId: string, key: string) => {
  const id = randomUUID();

  dataOf(orgId).productFields.set(id, key);

  return id;
};

/** Renames a product field's key, as a member would in core; the values move with it. */
export const renameProductField = (orgId: string, id: string, key: string) =>
  renameFieldOf(dataOf(orgId), id, key);

/** Puts a product in core's catalog. */
export const addProduct = (orgId: string, fields: ProductFields & { name: string }) =>
  products(dataOf(orgId)).create(fields);

/**
 * What `work` answered, and what it read of the organisation's catalog in core meanwhile: product
 * lookups and category lists.
 */
export const catalogReadsDuring = async <T>(orgId: string, work: () => Promise<T>) => {
  const { catalogReads } = dataOf(orgId);
  const before = { ...catalogReads };
  const result = await work();

  return {
    result,
    reads: {
      lookups: catalogReads.lookups - before.lookups,
      categoryLists: catalogReads.categoryLists - before.categoryLists,
    },
  };
};

/** The customer and company updates the plugin made in core, oldest first. */
export const contactUpdates = (orgId: string) => dataOf(orgId).contactUpdates;

/** Core's customers and companies stop answering (true) or answer again (false). */
export const setContactsDown = (orgId: string, down: boolean) => {
  dataOf(orgId).contactsError = down ? new ORPCError('SERVICE_UNAVAILABLE', { status: 503 }) : null;
};

/** Core's organisation record stops answering (true) or answers again (false). */
export const setOrganizationDown = (orgId: string, down: boolean) => {
  dataOf(orgId).organizationDown = down;
};

/** Core answers every customer and company call with `error` (a 4xx), or answers again (null). */
export const refuseContacts = (orgId: string, error: ORPCError<string, unknown> | null) => {
  dataOf(orgId).contactsError = error;
};

/** A customer or company as core has them now. */
export const coreContact = (orgId: string, type: 'customer' | 'company', id: string) =>
  type === 'customer' ? dataOf(orgId).customers.get(id) : dataOf(orgId).companies.get(id);

/** Puts a team member in core, with their email. */
export const addUser = (orgId: string, id: string, email: string | null) => {
  dataOf(orgId).users.set(id, email);
};

/** A segment (a shared view in core) holding these records. */
export const addSegment = (orgId: string, viewId: string, recordIds: string[]) => {
  putView(orgId, viewId, recordIds);
};
