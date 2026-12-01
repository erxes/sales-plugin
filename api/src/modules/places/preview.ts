import { ORPCError } from '@orpc/server';
import type { z } from 'zod';
import { categoryTree, lookupProducts, productsInViews } from '#/modules/deals/catalog.ts';
import { packageKeyOf } from './apply.ts';
import { planLine, viewIdsOf } from './rules.ts';
import type { PlacedLine, PlacesPreviewInput } from './schemas.ts';

/**
 * What entering a stage set up as `input` would do to its lines: each line whole, or split into
 * its whole packages and loose units, with the rule that placed each part. Nothing is saved.
 */
export const previewPlaces = async (
  orgId: string,
  input: z.output<typeof PlacesPreviewInput>,
): Promise<z.infer<typeof PlacedLine>[]> => {
  const [products, pathOf, views, packageKey] = await Promise.all([
    lookupProducts(
      orgId,
      input.lines.map((line) => line.productId),
    ),
    categoryTree(orgId),
    productsInViews(orgId, viewIdsOf(input)),
    packageKeyOf(orgId, input.packageField),
  ]);

  const rules = { split: input.split, places: input.places, packageKey };
  const catalog = { pathOf, views };

  return input.lines.flatMap((line, index) => {
    const product = products.get(line.productId);

    if (!product) throw new ORPCError('BAD_REQUEST', { message: 'No such product' });

    const unitPrice = line.unitPrice ?? product.price;

    return planLine(rules, { quantity: line.quantity, unitPrice }, product, catalog).map(
      ({ quantity, part, rule }) => {
        const matched = rule === null ? undefined : input.places[rule];

        return {
          line: index,
          productId: product.id,
          name: product.name,
          quantity,
          part,
          unitPrice,
          currency: product.currency,
          rule,
          branchId: matched?.branchId ?? null,
          departmentId: matched?.departmentId ?? null,
        };
      },
    );
  });
};
