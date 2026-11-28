import { randomUUID } from 'node:crypto';
import type { ProductWithValues, ProductCategory } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/** One organisation's products and categories in `fakeCore`, and how often the plugin read them. */
export interface Catalog {
  products: Map<string, ProductWithValues>;
  categories: Map<string, ProductCategory>;
  /** The products' Data Extensions fields: each one's key by id. */
  productFields: Map<string, string>;
  catalogReads: { lookups: number; categoryLists: number };
}

/** Core's product categories: removing one leaves its products uncategorised. */
export const productCategories = (data: Catalog) => ({
  list: async () => {
    data.catalogReads.categoryLists += 1;

    return { data: [...data.categories.values()] };
  },
  create: async (input: { name: string; parentId?: string }) => {
    const category: ProductCategory = {
      id: randomUUID(),
      name: input.name,
      code: null,
      parentId: input.parentId ?? null,
      createdAt: new Date().toISOString(),
    };

    data.categories.set(category.id, category);

    return category;
  },
  update: async ({ id, ...input }: { id: string; name?: string; parentId?: string }) => {
    const category = data.categories.get(id);

    if (!category) throw new ORPCError('NOT_FOUND', { status: 404 });

    const updated = { ...category, ...input };

    data.categories.set(id, updated);

    return updated;
  },
  remove: async ({ id }: { id: string }) => {
    if ([...data.categories.values()].some((category) => category.parentId === id)) {
      throw new ORPCError('CATEGORY_HAS_CHILDREN', { status: 409 });
    }

    data.categories.delete(id);

    for (const product of data.products.values()) {
      if (product.categoryId === id)
        data.products.set(product.id, { ...product, categoryId: null });
    }

    return { ok: true as const };
  },
});
