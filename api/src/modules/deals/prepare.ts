import type { Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import type { pipelines } from '#/db/schema/pipelines.ts';
import { categoryTree, lookupProducts } from './catalog.ts';
import { lineValues, productAllowed } from './lines.service.ts';
import type { LineInput } from './schemas.ts';

type Pipeline = typeof pipelines.$inferSelect;

/**
 * Lines ready to insert: each product looked up in core and checked against
 * the pipeline's product rules. Runs before the transaction opens.
 */
export const prepareLines = async (
  orgId: string,
  pipeline: Pipeline,
  inputs: LineInput[],
  currency: string,
) => {
  const ids = inputs.flatMap((line) => (line.productId ? [line.productId] : []));
  const products = ids.length ? await lookupProducts(orgId, ids) : new Map<string, Product>();

  const filtersByCategory =
    pipeline.productCategoryIds.length > 0 || pipeline.excludeCategoryIds.length > 0;

  const pathOf = filtersByCategory
    ? await categoryTree(orgId)
    : (categoryId: string | null) => (categoryId ? [categoryId] : []);

  return inputs.map((input) => {
    const product = input.productId ? products.get(input.productId) : undefined;

    if (product && !productAllowed(pipeline, product, pathOf)) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${product.name} isn't sold in this pipeline`,
      });
    }

    return lineValues(input, product, currency);
  });
};

export type PreparedLine = Awaited<ReturnType<typeof prepareLines>>[number];
