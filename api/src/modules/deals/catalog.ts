import type { Product, View } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';
import { goneFromCore } from '#/modules/shared.ts';

// What deals read from core: the organisation's currency and time zone, exchange rates,
// products, customers and companies. Call these before the transaction opens (`callsCore`).

const organizations = new Map<string, { currency: string; timeZone: string; until: number }>();

/** The organisation's currency (ISO 4217) and time zone, cached for five minutes. */
const organizationOf = async (orgId: string) => {
  const cached = organizations.get(orgId);

  if (cached && cached.until > Date.now()) return cached;

  const organization = await core
    .forOrg(orgId)
    .organizations.current()
    .catch(passCoreError('settings'));

  const found = {
    currency: organization.currency ?? 'MNT',
    timeZone: organization.timezone,
    until: Date.now() + 5 * 60_000,
  };

  organizations.set(orgId, found);

  return found;
};

/** The organisation's currency (ISO 4217). */
export const orgCurrency = async (orgId: string) => (await organizationOf(orgId)).currency;

/** The day `at` falls on in the organisation's time zone, `YYYY-MM-DD`. */
export const orgDay = async (orgId: string, at = new Date()) => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: (await organizationOf(orgId)).timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((piece) => piece.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
};

/** Core's rate of `currency` against `base` in force on `day`; null when the organisation has none. */
export const activeRate = (orgId: string, day: string, currency: string, base: string) =>
  core
    .forOrg(orgId)
    .exchangeRates.getActiveRate({ date: day, rateCurrency: currency, mainCurrency: base })
    .catch(passCoreError('exchange rates'));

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

  return new Map(pages.flatMap((page) => page.data).map((product) => [product.id, product]));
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

type ProductPage = {
  data: Product[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

/** Every page of one of core's product lists, from `cursor` on. */
export const allPages = async (
  fetchPage: (cursor?: string) => Promise<ProductPage>,
  cursor?: string,
): Promise<Product[]> => {
  const page = await fetchPage(cursor);

  if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor) return page.data;

  return [...page.data, ...(await allPages(fetchPage, page.pageInfo.endCursor))];
};

/** Every active product core has in a category, sold by any plugin. */
export const productsInCategory = (orgId: string, categoryId: string) =>
  allPages((cursor) =>
    core
      .forOrg(orgId)
      .products.list({ categoryId, all: true, limit: 100, cursor })
      .catch(passCoreError('products')),
  );

/** Core's product views the team shares: the old product segments. */
export const productViews = async (orgId: string) =>
  (await core.forOrg(orgId).views.list({ recordType: 'product' }).catch(passCoreError('views')))
    .data;

/** The ids of the products a product view holds now: core's products its filter and search match. */
export const productsInView = async (orgId: string, view: Pick<View, 'filter' | 'search'>) => {
  const found = await allPages((cursor) =>
    core
      .forOrg(orgId)
      .products.list({
        all: true,
        limit: 100,
        cursor,
        ...(view.filter && { filter: JSON.stringify(view.filter) }),
        ...(view.search && { search: view.search }),
      })
      .catch(passCoreError('products')),
  );

  return new Set(found.map((product) => product.id));
};

/** The products each of these product views holds now, by view id; one gone from core holds none. */
export const productsInViews = async (orgId: string, viewIds: string[]) => {
  const wanted = [...new Set(viewIds)];

  if (!wanted.length) return new Map<string, Set<string>>();

  const views = await productViews(orgId);

  const held = await Promise.all(
    wanted.map(async (id) => {
      const view = views.find((each) => each.id === id);

      return [id, view ? await productsInView(orgId, view) : new Set<string>()] as const;
    }),
  );

  return new Map(held);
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
