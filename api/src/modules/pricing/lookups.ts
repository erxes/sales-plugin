import type { Product } from '@erxes/core-contract';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';
import {
  allPages,
  lookupProducts,
  productsInView,
  productViews,
  withSubcategories,
} from '#/modules/deals/catalog.ts';

// What pricing reads from core while it prices one purchase, each asked once. Pricing fails
// closed: what core can't answer matches no plan, and the purchase sells at its own price.

export type ContactKind = 'customer' | 'company' | 'user';

const failClosed =
  <T>(orgId: string, what: string, fallback: T) =>
  (error: unknown): T => {
    logger.warn({ err: error, orgId, what }, 'pricing could not ask core; no plan matches it');

    return fallback;
  };

/** Each key's value, loaded once. */
const memo = <V>() => {
  const values = new Map<string, Promise<V>>();

  return (key: string, load: () => Promise<V>) => {
    let value = values.get(key);

    if (!value) {
      value = load();
      values.set(key, value);
    }

    return value;
  };
};

/** Core's answers for one pricing, asked once each. */
export const pricingLookups = (orgId: string) => {
  const client = core.forOrg(orgId);
  const productMemo = memo<Map<string, Product>>();
  const categoryMemo = memo<Set<string>>();
  const segmentMemo = memo<Set<string>>();
  const factMemo = memo<string[]>();
  const memberMemo = memo<boolean>();
  const listMemo = memo<Product[]>();

  const products = (ids: string[]) =>
    productMemo([...new Set(ids)].toSorted().join(','), () =>
      lookupProducts(orgId, ids).catch(failClosed(orgId, 'products', new Map<string, Product>())),
    );

  /** The categories and those under them. */
  const categories = (ids: string[]) =>
    categoryMemo([...ids].toSorted().join(','), async () =>
      ids.length
        ? new Set(await withSubcategories(orgId, ids).catch(failClosed(orgId, 'categories', [])))
        : new Set<string>(),
    );

  /** The products a shared product view holds now. */
  const segment = (viewId: string) =>
    segmentMemo(viewId, async () => {
      const views = await productViews(orgId).catch(failClosed(orgId, 'product views', []));
      const view = views.find((each) => each.id === viewId);

      return view
        ? productsInView(orgId, view).catch(failClosed(orgId, 'product view', new Set<string>()))
        : new Set<string>();
    });

  /** Active products of core's catalog: in a category, with tags, or every one. */
  const listed = (query: { categoryId?: string; tagIds?: string[] }) =>
    listMemo(JSON.stringify(query), () =>
      allPages((cursor) =>
        client.products.list({
          all: true,
          limit: 100,
          cursor,
          ...(query.categoryId && { categoryId: query.categoryId }),
          ...(query.tagIds && { tagIds: query.tagIds.join(',') }),
        }),
      ).catch(failClosed(orgId, 'products', [])),
    );

  /** A customer's or company's tags; a team member has none in core. */
  const tagsOf = (kind: ContactKind, id: string) =>
    factMemo(`${kind}:${id}`, async () => {
      if (kind === 'user') return [];

      const record =
        kind === 'customer'
          ? await client.customers.get({ id }).catch(failClosed(orgId, 'customer', null))
          : await client.companies.get({ id }).catch(failClosed(orgId, 'company', null));

      return record?.tagIds ?? [];
    });

  /** Whether a customer or company is in a shared customer or company view. */
  const inView = (viewId: string, id: string) =>
    memberMemo(`${viewId}:${id}`, () =>
      client.views
        .matches({ viewId, recordIds: [id] })
        .then((result) => result.recordIds.includes(id))
        .catch(failClosed(orgId, 'customer view', false)),
    );

  return { products, categories, segment, listed, tagsOf, inView };
};

export type PricingLookups = ReturnType<typeof pricingLookups>;
