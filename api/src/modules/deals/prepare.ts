import type { Product } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { permission } from '#/core.ts';
import type { pipelines } from '#/db/schema/pipelines.ts';
import { lookupProducts, rulePaths } from './catalog.ts';
import { lineValues, productAllowed } from './lines.service.ts';
import type { LineInput } from './schemas.ts';

type Pipeline = typeof pipelines.$inferSelect;

/** The line as saved, before an update. */
interface SavedLine {
  productId: string | null;
  currency: string;
  unitPrice: number;
}

type Prepared = ReturnType<typeof lineValues>;

/**
 * Whether the line sells its product at a price of the member's own: neither the product's
 * price in its currency nor what the line was already sold at.
 */
const setsPrice = (line: Prepared, product: Product | undefined, saved: SavedLine | undefined) =>
  product !== undefined &&
  !(product.currency === line.currency && product.price === line.unitPrice) &&
  !(
    saved?.productId === line.productId &&
    saved.currency === line.currency &&
    saved.unitPrice === line.unitPrice
  );

/**
 * Lines ready to insert: each product looked up in core and checked against the pipeline's
 * product rules, and a price of the member's own checked against their permission. Runs before
 * the transaction opens.
 */
export const prepareLines = async (
  member: PluginMember,
  pipeline: Pipeline,
  inputs: LineInput[],
  currency: string,
  saved?: SavedLine,
) => {
  const ids = inputs.flatMap((line) => (line.productId ? [line.productId] : []));

  const products = ids.length
    ? await lookupProducts(member.orgId, ids)
    : new Map<string, Product>();

  const pathOf = await rulePaths(member.orgId, pipeline);
  const pricesAllowed = member.can(permission('deal.change_prices'));

  return inputs.map((input) => {
    const product = input.productId ? products.get(input.productId) : undefined;

    if (product && !productAllowed(pipeline, product, pathOf)) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${product.name} isn't sold in this pipeline`,
      });
    }

    const line = lineValues(input, product, currency);

    if (!pricesAllowed && setsPrice(line, product, saved)) {
      throw new ORPCError('FORBIDDEN', {
        message: `Selling ${line.name} at another price needs the ${permission('deal.change_prices')} permission`,
      });
    }

    return line;
  });
};

export type PreparedLine = Awaited<ReturnType<typeof prepareLines>>[number];
