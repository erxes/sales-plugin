import type { Product } from '@erxes/core-contract';
import type { pricingPlans } from '#/db/schema/pricing.ts';
import type { PricingLookups } from './lookups.ts';

// Which products a plan prices: its products, bundles, categories (with the ones under them),
// tags or core's shared product views, less its excluded products and categories.

type Plan = typeof pricingPlans.$inferSelect;

const notExcluded = (plan: Plan) => (id: string) => !plan.excludeProductIds.includes(id);

/** Of the bought products, the ones the plan prices. A bundle counts only when all of it is bought. */
export const allowedProducts = async (
  plan: Plan,
  productIds: string[],
  lookups: PricingLookups,
): Promise<string[]> => {
  const bought = new Set(productIds);

  switch (plan.applyType) {
    case 'product':
      return productIds.filter((id) => plan.productIds.includes(id));
    case 'bundle':
      return plan.bundles
        .filter((bundle) => bundle.length > 0 && bundle.every((id) => bought.has(id)))
        .flat()
        .filter((id, index, all) => all.indexOf(id) === index);
    case 'segment': {
      const segments = await Promise.all(plan.segmentIds.map((id) => lookups.segment(id)));

      return productIds
        .filter(notExcluded(plan))
        .filter((id) => segments.some((segment) => segment.has(id)));
    }

    case 'category': {
      const candidates = productIds.filter(notExcluded(plan));

      if (!candidates.length || !plan.categoryIds.length) return [];

      const [products, included, excluded] = await Promise.all([
        lookups.products(candidates),
        lookups.categories(plan.categoryIds),
        lookups.categories(plan.excludeCategoryIds),
      ]);

      return candidates.filter((id) => {
        const categoryId = products.get(id)?.categoryId;

        return Boolean(categoryId && included.has(categoryId) && !excluded.has(categoryId));
      });
    }

    case 'tag': {
      const candidates = productIds.filter(notExcluded(plan));

      if (!candidates.length || !plan.tagIds.length) return [];

      const products = await lookups.products(candidates);

      return candidates.filter((id) => {
        const tags = products.get(id)?.tagIds ?? [];

        return (
          tags.some((tag) => plan.tagIds.includes(tag)) &&
          !tags.some((tag) => plan.excludeTagIds.includes(tag))
        );
      });
    }
  }
};

/** Every product of core's catalog the plan prices, as core has them now. */
export const productsOfPlan = async (plan: Plan, lookups: PricingLookups): Promise<Product[]> => {
  const keep = (products: Product[]) => products.filter((product) => notExcluded(plan)(product.id));

  switch (plan.applyType) {
    case 'product':
      return [...(await lookups.products(plan.productIds)).values()];
    case 'bundle':
      return [...(await lookups.products(plan.bundles.flat())).values()];
    case 'segment': {
      const segments = await Promise.all(plan.segmentIds.map((id) => lookups.segment(id)));
      const ids = [...new Set(segments.flatMap((segment) => [...segment]))];

      return keep([...(await lookups.products(ids)).values()]);
    }

    case 'category': {
      const excluded = await lookups.categories(plan.excludeCategoryIds);

      const found = await Promise.all(
        plan.categoryIds.map((categoryId) => lookups.listed({ categoryId })),
      );

      const unique = new Map(found.flat().map((product) => [product.id, product]));

      return keep(
        [...unique.values()].filter(
          (product) => !product.categoryId || !excluded.has(product.categoryId),
        ),
      );
    }

    case 'tag':
      return plan.tagIds.length
        ? keep(
            (await lookups.listed({ tagIds: plan.tagIds })).filter(
              (product) => !product.tagIds.some((tag) => plan.excludeTagIds.includes(tag)),
            ),
          )
        : [];
  }
};
