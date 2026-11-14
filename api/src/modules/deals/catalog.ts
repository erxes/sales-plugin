import type { Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';

// What deals read from core: the organisation's currency, products, customers
// and companies. Call these before the transaction opens (`callsCore`).

const unavailable = (what: string) => (error: unknown) => {
  if (error instanceof ORPCError && error.status === 404) return null;

  throw new ORPCError('SERVICE_UNAVAILABLE', {
    message: `erxes ${what} could not be reached. Try again shortly.`,
    cause: error,
  });
};

const currencies = new Map<string, { currency: string; until: number }>();

/** The organisation's currency (ISO 4217), cached for five minutes. */
export const orgCurrency = async (orgId: string) => {
  const cached = currencies.get(orgId);

  if (cached && cached.until > Date.now()) return cached.currency;

  const organization = await core
    .forOrg(orgId)
    .organizations.current()
    .catch(unavailable('settings'));
  const currency = organization?.currency ?? 'MNT';

  currencies.set(orgId, { currency, until: Date.now() + 5 * 60_000 });

  return currency;
};

/** Core's products by id; unknown ids are missing from the map. */
export const lookupProducts = async (orgId: string, ids: string[]) => {
  const unique = [...new Set(ids)];
  const found = new Map<string, Product>();

  for (let start = 0; start < unique.length; start += 100) {
    const page = await core
      .forOrg(orgId)
      .products.lookup({ ids: unique.slice(start, start + 100).join(',') })
      .catch(unavailable('products'));

    for (const product of page?.data ?? []) found.set(product.id, product);
  }

  return found;
};

const categoryParents = async (orgId: string) => {
  const result = await core.forOrg(orgId).productCategories.list().catch(unavailable('categories'));

  return new Map((result?.data ?? []).map((category) => [category.id, category.parentId]));
};

const pathIn = (parents: Map<string, string | null>) => (categoryId: string | null) => {
  const path: string[] = [];

  for (let id = categoryId; id && !path.includes(id); id = parents.get(id) ?? null) path.push(id);

  return path;
};

/** Core's category tree: `pathOf(id)` is the category and its ancestors. */
export const categoryTree = async (orgId: string) => pathIn(await categoryParents(orgId));

/** The categories and every category under them. */
export const withSubcategories = async (orgId: string, ids: string[]) => {
  if (!ids.length) return [];

  const parents = await categoryParents(orgId);
  const pathOf = pathIn(parents);
  const wanted = new Set(ids);

  return [...parents.keys()].filter((id) => pathOf(id).some((above) => wanted.has(above)));
};

/** Every active product core has in a category, sold by any plugin. */
export const productsInCategory = async (orgId: string, categoryId: string) => {
  const products: Product[] = [];
  let cursor: string | undefined;

  for (;;) {
    const page = await core
      .forOrg(orgId)
      .products.list({ categoryId, all: true, limit: 100, cursor })
      .catch(unavailable('products'));

    products.push(...(page?.data ?? []));

    if (!page?.pageInfo.hasNextPage || !page.pageInfo.endCursor) return products;

    cursor = page.pageInfo.endCursor;
  }
};

/** Fails with BAD_REQUEST when the customer or company isn't in core. */
export const assertContacts = async (
  orgId: string,
  contacts: { customerId?: string | null; companyId?: string | null },
) => {
  const client = core.forOrg(orgId);

  if (contacts.customerId) {
    const customer = await client.customers
      .get({ id: contacts.customerId })
      .catch(unavailable('customers'));

    if (!customer) throw new ORPCError('BAD_REQUEST', { message: 'No such customer' });
  }

  if (contacts.companyId) {
    const company = await client.companies
      .get({ id: contacts.companyId })
      .catch(unavailable('companies'));

    if (!company) throw new ORPCError('BAD_REQUEST', { message: 'No such company' });
  }
};

/** Marks products as used by sales, so core lists them among sales' products. */
export const useProducts = async (orgId: string, ids: string[]) => {
  const unique = [...new Set(ids)];

  for (let start = 0; start < unique.length; start += 100) {
    await core
      .forOrg(orgId)
      .products.use({ ids: unique.slice(start, start + 100), used: true })
      .catch((error: unknown) => {
        logger.warn({ err: error, orgId }, 'could not mark products as used by sales');
      });
  }
};
