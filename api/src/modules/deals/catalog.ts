import type { Product } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';
import { goneFromCore } from '#/modules/shared.ts';

// What deals read from core: the organisation's currency, products, customers
// and companies. Call these before the transaction opens (`callsCore`).

const currencies = new Map<string, { currency: string; until: number }>();

/** The organisation's currency (ISO 4217), cached for five minutes. */
export const orgCurrency = async (orgId: string) => {
  const cached = currencies.get(orgId);

  if (cached && cached.until > Date.now()) return cached.currency;

  const organization = await core
    .forOrg(orgId)
    .organizations.current()
    .catch(passCoreError('settings'));

  const currency = organization.currency ?? 'MNT';

  currencies.set(orgId, { currency, until: Date.now() + 5 * 60_000 });

  return currency;
};

/** The ids without repeats, in pages of 100: core takes at most that many per call. */
const pagesOf = (ids: string[]) => {
  const unique = [...new Set(ids)];

  return Array.from({ length: Math.ceil(unique.length / 100) }, (_, page) =>
    unique.slice(page * 100, page * 100 + 100),
  );
};

/** Core's products by id; unknown ids are missing from the map. */
export const lookupProducts = async (orgId: string, ids: string[]) => {
  const pages = await Promise.all(
    pagesOf(ids).map((page) =>
      core
        .forOrg(orgId)
        .products.lookup({ ids: page.join(',') })
        .catch(passCoreError('products')),
    ),
  );

  return new Map<string, Product>(
    pages.flatMap((page) => page.data).map((product) => [product.id, product]),
  );
};

/** Core's product categories, all of them. */
export const productCategories = async (orgId: string) =>
  (await core.forOrg(orgId).productCategories.list().catch(passCoreError('categories'))).data;

const categoryParents = async (orgId: string) =>
  new Map((await productCategories(orgId)).map((category) => [category.id, category.parentId]));

const pathIn = (parents: Map<string, string | null>) => (categoryId: string | null) => {
  const path: string[] = [];

  for (let id = categoryId; id && !path.includes(id); id = parents.get(id) ?? null) path.push(id);

  return path;
};

/** Core's category tree: `pathOf(id)` is the category and its ancestors. */
export const categoryTree = async (orgId: string) => pathIn(await categoryParents(orgId));

/**
 * `pathOf(id)` for a pipeline's product rules: core's category tree when they name categories,
 * else the category alone, with no call to core.
 */
export const rulePaths = async (
  orgId: string,
  rules: { productCategoryIds: string[]; excludeCategoryIds: string[] },
) =>
  rules.productCategoryIds.length > 0 || rules.excludeCategoryIds.length > 0
    ? categoryTree(orgId)
    : (categoryId: string | null) => (categoryId ? [categoryId] : []);

/** The categories and every category under them. */
export const withSubcategories = async (orgId: string, ids: string[]) => {
  if (!ids.length) return [];

  const parents = await categoryParents(orgId);
  const pathOf = pathIn(parents);
  const wanted = new Set(ids);

  return [...parents.keys()].filter((id) => pathOf(id).some((above) => wanted.has(above)));
};

/** Every active product core has in a category, sold by any plugin. */
export const productsInCategory = async (
  orgId: string,
  categoryId: string,
  cursor?: string,
): Promise<Product[]> => {
  const page = await core
    .forOrg(orgId)
    .products.list({ categoryId, all: true, limit: 100, cursor })
    .catch(passCoreError('products'));

  const products = page.data;

  if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor) return products;

  return [...products, ...(await productsInCategory(orgId, categoryId, page.pageInfo.endCursor))];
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
      .catch(goneFromCore('customers'));

    if (!customer) throw new ORPCError('BAD_REQUEST', { message: 'No such customer' });
  }

  if (contacts.companyId) {
    const company = await client.companies
      .get({ id: contacts.companyId })
      .catch(goneFromCore('companies'));

    if (!company) throw new ORPCError('BAD_REQUEST', { message: 'No such company' });
  }
};

/** Marks products as used by sales, so core lists them among sales' products. */
export const useProducts = async (orgId: string, ids: string[]) => {
  await Promise.all(
    pagesOf(ids).map((page) =>
      core
        .forOrg(orgId)
        .products.use({ ids: page, used: true })
        .catch((error: unknown) => {
          logger.warn({ err: error, orgId }, 'could not mark products as used by sales');
        }),
    ),
  );
};
