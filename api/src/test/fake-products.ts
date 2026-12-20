import { randomUUID } from 'node:crypto';
import type { ProductWithValues } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import type { Catalog } from './fake-categories.ts';
import { listedProducts, type ProductQuery } from './fake-views.ts';

const now = () => new Date().toISOString();

export type ProductFields = Partial<Omit<ProductWithValues, 'id' | 'createdAt' | 'updatedAt'>>;

const assertCodeFree = (data: Catalog, code: string | null | undefined, id?: string) => {
  const taken = [...data.products.values()].find(
    (product) => code && product.code?.toLowerCase() === code.toLowerCase() && product.id !== id,
  );

  if (taken) {
    throw new ORPCError('PRODUCT_CODE_EXISTS', { status: 409, data: { productId: taken.id } });
  }
};

const assertCategory = (data: Catalog, categoryId: string | null | undefined) => {
  if (categoryId && !data.categories.has(categoryId)) {
    throw new ORPCError('INVALID_CATEGORY', { status: 400 });
  }
};

/** What a product core makes has before its own fields. */
const BLANK = {
  kind: 'goods',
  status: 'active',
  shortName: null,
  code: null,
  barcode: null,
  barcodes: [],
  subUnits: [],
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
  values: {},
  archivedAt: null,
  stockTracking: 'none',
} satisfies Partial<ProductWithValues>;

/** Core's products: codes are unique, and a category must exist. */
export const products = (data: Catalog) => ({
  create: async (input: ProductFields & { name: string }) => {
    assertCodeFree(data, input.code);
    assertCategory(data, input.categoryId);

    const product: ProductWithValues = {
      ...BLANK,
      id: randomUUID(),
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
  lookup: async ({ ids }: { ids: string }) => {
    data.catalogReads.lookups += 1;

    return {
      data: ids.split(',').flatMap((id) => {
        const product = data.products.get(id);

        return product ? [product] : [];
      }),
    };
  },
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

/** Core's fields: the products' (`core.product`) only, each with its id and key. */
export const productFieldsOf = (data: Catalog) => ({
  list: async ({ recordType }: { recordType: string }) => ({
    data:
      recordType === 'core.product'
        ? [...data.productFields].map(([id, key]) => ({ id, key, recordType }))
        : [],
  }),
});

/** A product field's new key, as core renames it: every product's value moves to it. */
export const renameFieldOf = (data: Catalog, id: string, key: string) => {
  const before = data.productFields.get(id);

  if (before === undefined) throw new Error(`No product field ${id}`);

  data.productFields.set(id, key);

  for (const product of data.products.values()) {
    const { [before]: value, ...rest } = product.values;

    if (value !== undefined) product.values = { ...rest, [key]: value };
  }
};
