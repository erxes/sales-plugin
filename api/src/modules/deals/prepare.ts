import type { Product } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { permission } from '#/core.ts';
import type { pipelines } from '#/db/schema/pipelines.ts';
import { withBasePrices } from '#/modules/pricing/discounts.ts';
import { lookupProducts, rulePaths } from './catalog.ts';
import { lineValues, productAllowed } from './lines.service.ts';
import type { LineInput } from './schemas.ts';

type Pipeline = typeof pipelines.$inferSelect;

/** Where the deal sells: its pipeline, and the first of its branches and departments. */
export interface LinePlace {
  pipeline: Pipeline;
  branchId?: string | null | undefined;
  departmentId?: string | null | undefined;
}

/** The products at the price a line takes where the deal is: its base price, if a plan sets one. */
export const atDealPrices = (orgId: string, place: LinePlace, products: Map<string, Product>) =>
  withBasePrices(
    orgId,
    {
      boardId: place.pipeline.boardId,
      pipelineId: place.pipeline.id,
      branchId: place.branchId,
      departmentId: place.departmentId,
    },
    products,
  );

/** The line as saved, before an update. */
interface SavedLine {
  productId: string | null;
  currency: string;
  unitPrice: number;
}

type Prepared = ReturnType<typeof lineValues>;

/**
 * Whether the line sells its product at a price of the member's own: neither the product's
 * price in its currency (its base price where the deal is) nor what the line was already sold at.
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
 * Lines ready to insert: each product looked up in core at its base price where the deal is and
 * checked against the pipeline's product rules, and a price of the member's own checked against
 * their permission. Runs before the transaction opens.
 */
export const prepareLines = async (
  member: PluginMember,
  place: LinePlace,
  inputs: LineInput[],
  currency: string,
  saved?: SavedLine,
) => {
  const { pipeline } = place;
  const ids = inputs.flatMap((line) => (line.productId ? [line.productId] : []));

  const products = await atDealPrices(
    member.orgId,
    place,
    ids.length ? await lookupProducts(member.orgId, ids) : new Map<string, Product>(),
  );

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
