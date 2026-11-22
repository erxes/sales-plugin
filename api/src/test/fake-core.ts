import { randomUUID } from 'node:crypto';
import type { Company, Customer, Product, ProductCategory } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { blankCustomer } from './fake-customer.ts';
import { productCategories } from './fake-categories.ts';
import { fakePayments } from './fake-payments.ts';
import { fakeUnits } from './fake-units.ts';
import {
  assertListLimit,
  type ContactQuery,
  contactPage,
  fakeViews,
  listedProducts,
  putView,
  type ProductQuery,
} from './fake-views.ts';

/**
 * Core's catalog and customers in memory, per organisation: what the plugin
 * calls through `core.forOrg(orgId)`. Tests swap it in with
 * `vi.mock('#/core.ts', ...)` (see `mockCore`).
 */
interface OrgData {
  products: Map<string, Product>;
  categories: Map<string, ProductCategory>;
  customers: Map<string, Customer>;
  companies: Map<string, FakeCompany>;
  /** Every `customers.update` and `companies.update` the plugin made, oldest first. */
  contactUpdates: { type: 'customer' | 'company'; id: string; state?: string }[];
  /** While set, every customer and company call fails with it: core down, or refusing. */
  contactsError: ORPCError<string, unknown> | null;
  /** Team members' emails by id. */
  users: Map<string, string | null>;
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
      customers: new Map(),
      companies: new Map(),
      contactUpdates: [],
      contactsError: null,
      users: new Map(),
    };
    orgs.set(orgId, data);
  }

  return data;
};

const now = () => new Date().toISOString();

type ProductFields = Partial<Omit<Product, 'id' | 'createdAt' | 'updatedAt'>>;

const assertCodeFree = (data: OrgData, code: string | null | undefined, id?: string) => {
  const taken = [...data.products.values()].find(
    (product) => code && product.code?.toLowerCase() === code.toLowerCase() && product.id !== id,
  );

  if (taken) {
    throw new ORPCError('PRODUCT_CODE_EXISTS', { status: 409, data: { productId: taken.id } });
  }
};

const assertCategory = (data: OrgData, categoryId: string | null | undefined) => {
  if (categoryId && !data.categories.has(categoryId)) {
    throw new ORPCError('INVALID_CATEGORY', { status: 400 });
  }
};

const products = (data: OrgData) => ({
  create: async (input: ProductFields & { name: string }) => {
    assertCodeFree(data, input.code);
    assertCategory(data, input.categoryId);

    const product: Product = {
      id: randomUUID(),
      kind: 'goods',
      status: 'active',
      code: null,
      barcode: null,
      categoryId: null,
      description: null,
      unit: 'pcs',
      price: 0,
      currency: 'MNT',
      imageIds: [],
      weightGrams: null,
      lengthMm: null,
      widthMm: null,
      heightMm: null,
      plugins: ['ecommerce'],
      customFields: {},
      archivedAt: null,
      ...input,
      parentId: input.parentId ?? null,
      variantOptions: input.variantOptions ?? {},
      tagIds: input.tagIds ?? [],
      createdAt: now(),
      updatedAt: now(),
    };

    data.products.set(product.id, product);

    return product;
  },
  update: async ({ id, ...input }: ProductFields & { id: string }) => {
    const product = data.products.get(id);

    if (!product) throw new ORPCError('NOT_FOUND', { status: 404 });

    assertCodeFree(data, input.code, id);
    assertCategory(data, input.categoryId);

    const updated = { ...product, ...input, updatedAt: now() };

    data.products.set(id, updated);

    return updated;
  },
  get: async ({ id }: { id: string }) => {
    const product = data.products.get(id);

    if (!product) throw new ORPCError('NOT_FOUND', { status: 404 });

    return product;
  },
  lookup: async ({ ids }: { ids: string }) => ({
    data: ids.split(',').flatMap((id) => {
      const product = data.products.get(id);

      return product ? [product] : [];
    }),
  }),
  // Core's paging: up to `limit` (30 unless given) after the `cursor` product.
  list: async (query: ProductQuery) => {
    const found = listedProducts([...data.products.values()], [...data.categories.values()], query);
    const start = query.cursor ? found.findIndex((product) => product.id === query.cursor) + 1 : 0;
    const page = found.slice(start, start + (query.limit ?? 30));

    return {
      data: page,
      pageInfo: {
        hasNextPage: start + page.length < found.length,
        hasPreviousPage: start > 0,
        startCursor: page[0]?.id ?? null,
        endCursor: page.at(-1)?.id ?? null,
      },
      totalCount: found.length,
    };
  },
  use: async ({ ids }: { ids: string[]; used: boolean }) => ({
    data: ids.flatMap((id) => {
      const product = data.products.get(id);

      return product ? [product] : [];
    }),
  }),
});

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

    const updated = { ...customer, ...(state && { state }), updatedAt: now() };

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
        current: async () => ({ id: orgId, name: orgId, country: 'MN', currency: 'MNT' }),
      },
    };
  },
  registerManifest: async () => ({ ok: true as const, warnings: [] }),
  signal: async () => ({ ok: true as const }),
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

/** Puts a product in core's catalog. */
export const addProduct = (orgId: string, fields: ProductFields & { name: string }) =>
  products(dataOf(orgId)).create(fields);

/** The customer and company updates the plugin made in core, oldest first. */
export const contactUpdates = (orgId: string) => dataOf(orgId).contactUpdates;

/** Core's customers and companies stop answering (true) or answer again (false). */
export const setContactsDown = (orgId: string, down: boolean) => {
  dataOf(orgId).contactsError = down ? new ORPCError('SERVICE_UNAVAILABLE', { status: 503 }) : null;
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
