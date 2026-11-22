import { Product } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { core } from '#/core.ts';
import type { pipelines } from '#/db/schema/pipelines.ts';
import { CursorPage, Id } from '#/modules/shared.ts';
import { rulePaths } from './catalog.ts';
import { productAllowed } from './lines.service.ts';
import { atDealPrices, type LinePlace } from './prepare.ts';

type Pipeline = typeof pipelines.$inferSelect;

/** A page of the products a deal's lines can take. */
export const LineProductsQuery = z.object({
  dealId: Id,
  /** A name, or a code as a whole. */
  search: z.string().trim().max(100).optional(),
  /** That category and the ones under it. */
  categoryId: Id.optional(),
  /** The page before's `nextCursor`. */
  cursor: Id.optional(),
  limit: z.int().min(1).max(100).default(30),
});

type Query = Omit<z.infer<typeof LineProductsQuery>, 'dealId'>;

/**
 * What a picker shows of a product, and what adding it as a line needs: `price` is what a line
 * takes where the deal is, and `listPrice` core's own when a base price plan changed it.
 */
const LineProduct = Product.pick({
  id: true,
  kind: true,
  name: true,
  code: true,
  unit: true,
  price: true,
  currency: true,
  categoryId: true,
}).extend({ listPrice: z.number().nullable() });

export const LineProducts = CursorPage(LineProduct).extend({
  /** Every product the search finds; null while the pipeline narrows them, or past core's count. */
  totalCount: z.int().nullable(),
});

type Page = z.infer<typeof LineProducts>;

/** A page as core's products fill it, before the prices where the deal is. */
type CorePage = Omit<Page, 'items'> & { items: Product[] };

/** Core's pages one request reads, at most, to fill a page the pipeline narrows. */
const ROUNDS = 5;

const narrows = (pipeline: Pipeline) =>
  [
    pipeline.productIds,
    pipeline.productCategoryIds,
    pipeline.excludeProductIds,
    pipeline.excludeCategoryIds,
  ].some((ids) => ids.length > 0);

/** The products at the prices a line takes where the deal is. */
const atBasePrices = async (orgId: string, place: LinePlace, page: CorePage): Promise<Page> => {
  const based = await atDealPrices(
    orgId,
    place,
    new Map(page.items.map((product) => [product.id, product])),
  );

  return {
    ...page,
    items: page.items.map((product) => {
      const price = based.get(product.id)?.price ?? product.price;

      return { ...product, price, listPrice: price === product.price ? null : product.price };
    }),
  };
};

/**
 * A page of core's products, newest first, that the pipeline's deals can take: its product
 * rules applied as adding a line applies them, at the prices a line takes there. Core's pages
 * are read until the page is full or `ROUNDS` have gone by; a short page, even an empty one,
 * still has its `nextCursor`.
 */
export const lineProducts = async (orgId: string, place: LinePlace, query: Query) => {
  const { pipeline } = place;
  const pathOf = await rulePaths(orgId, pipeline);
  const narrowed = narrows(pipeline);

  const read = async (
    cursor: string | undefined,
    found: Product[],
    round: number,
  ): Promise<CorePage> => {
    const page = await core
      .forOrg(orgId)
      .products.list({
        all: true,
        search: query.search || undefined,
        categoryId: query.categoryId,
        cursor,
        limit: query.limit,
      })
      .catch(passCoreError('products'));

    const allowed = [
      ...found,
      ...page.data.filter((product) => productAllowed(pipeline, product, pathOf)),
    ];

    const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    // Core counts on its first page only.
    const totalCount = narrowed || page.totalCapped ? null : (page.totalCount ?? null);

    if (allowed.length >= query.limit) {
      const items = allowed.slice(0, query.limit);
      const more = allowed.length > query.limit || next !== null;

      // The next page starts after the last product shown, which may be inside core's page.
      return { items, nextCursor: more ? (items.at(-1)?.id ?? null) : null, totalCount };
    }

    if (next && round + 1 < ROUNDS) return read(next, allowed, round + 1);

    return { items: allowed, nextCursor: next, totalCount };
  };

  return atBasePrices(orgId, place, await read(query.cursor, [], 0));
};
