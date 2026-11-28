import { randomUUID } from 'node:crypto';
import { CursorQuery, type ProductWithValues, type ProductCategory } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';

/** Core refuses a list query asking for more than its contract pages at once (100). */
export const assertListLimit = (limit: number | undefined) => {
  if (!CursorQuery.shape.limit.safeParse(limit).success) {
    throw new ORPCError('BAD_REQUEST', { message: `A list takes at most 100, not ${limit}` });
  }
};

/** A shared view; its filter names the records it holds, which core would find by query. */
interface FakeView {
  id: string;
  name: string;
  recordType: string;
  filter: { recordIds: string[] };
  search: null;
}

const views = new Map<string, Map<string, FakeView>>();

const viewsOf = (orgId: string) => {
  let found = views.get(orgId);

  if (!found) {
    found = new Map();
    views.set(orgId, found);
  }

  return found;
};

/** Core's `views` calls for one organisation. */
export const fakeViews = (orgId: string) => ({
  list: async ({ recordType }: { recordType: string }) => ({
    data: [...viewsOf(orgId).values()].filter((view) => view.recordType === recordType),
  }),
  matches: async ({ viewId, recordIds }: { viewId: string; recordIds: string[] }) => ({
    recordIds: recordIds.filter((id) => viewsOf(orgId).get(viewId)?.filter.recordIds.includes(id)),
  }),
});

/** Shares a view of `recordType` in core that holds these records. */
export const addView = (orgId: string, recordType: string, recordIds: string[]) => {
  const view: FakeView = {
    id: randomUUID(),
    name: `${recordType} view`,
    recordType,
    filter: { recordIds },
    search: null,
  };

  viewsOf(orgId).set(view.id, view);

  return view;
};

/** A segment with a known id: a shared view of customers holding these records. */
export const putView = (orgId: string, id: string, recordIds: string[]) => {
  viewsOf(orgId).set(id, {
    id,
    name: 'segment',
    recordType: 'core:customer',
    filter: { recordIds },
    search: null,
  });
};

const ViewFilter = z.object({ recordIds: z.array(z.string()) });

/** The records a view's filter holds, given as a list's `filter` (JSON); null without one. */
const viewRecordIds = (filter: string | undefined) =>
  filter ? ViewFilter.parse(JSON.parse(filter)).recordIds : null;

/** A customer or company list query, as core takes it. */
export type ContactQuery = { search?: string; filter?: string; cursor?: string; limit?: number };

/**
 * Core's page of a contact list: the rows whose `searched` values hold the search, in the query's
 * view, up to `limit` (30 unless given) after the `cursor` row, with the count of all of them.
 */
export const contactPage = <T extends { id: string }>(
  rows: T[],
  query: ContactQuery,
  searched: (row: T) => (string | null | undefined)[],
) => {
  assertListLimit(query.limit);

  const search = query.search?.toLowerCase() ?? '';
  const inView = viewRecordIds(query.filter);

  const found = rows.filter(
    (row) =>
      (!search || searched(row).some((value) => value?.toLowerCase().includes(search))) &&
      (!inView || inView.includes(row.id)),
  );

  const start = query.cursor ? found.findIndex((row) => row.id === query.cursor) + 1 : 0;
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
};

/** A category and every one under it. */
const subcategoriesOf = (categories: ProductCategory[], id: string) => {
  const found = new Set([id]);
  let grew = true;

  while (grew) {
    const added = categories.filter(
      (category) => category.parentId && found.has(category.parentId) && !found.has(category.id),
    );

    for (const category of added) found.add(category.id);
    grew = added.length > 0;
  }

  return found;
};

export type ProductQuery = {
  search?: string;
  categoryId?: string;
  tagIds?: string;
  filter?: string;
  cursor?: string;
  limit?: number;
};

/**
 * The products `products.list` finds: by name or exact code, in a category or one under it,
 * with any of the tags, in a view's filter.
 */
export const listedProducts = (
  products: ProductWithValues[],
  categories: ProductCategory[],
  query: ProductQuery,
) => {
  const categoryIds = query.categoryId ? subcategoriesOf(categories, query.categoryId) : null;
  const tagIds = query.tagIds?.split(',');
  const viewIds = viewRecordIds(query.filter);
  const search = query.search?.toLowerCase();

  return products.filter(
    (product) =>
      (!search ||
        product.name.toLowerCase().includes(search) ||
        product.code?.toLowerCase() === search) &&
      (!categoryIds || (product.categoryId !== null && categoryIds.has(product.categoryId))) &&
      (!tagIds || tagIds.some((tagId) => product.tagIds.includes(tagId))) &&
      (!viewIds || viewIds.includes(product.id)),
  );
};
