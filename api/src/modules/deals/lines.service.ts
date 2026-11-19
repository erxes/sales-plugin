import type { Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import type { pipelines } from '#/db/schema/pipelines.ts';
import type { LineInput } from './schemas.ts';

type Pipeline = typeof pipelines.$inferSelect;

/** The money on a line, in the smallest unit: gross − discount + tax. */
export const lineAmounts = (line: {
  quantity: number;
  unitPrice: number;
  discount?: number;
  discountPercent: number;
  taxPercent: number;
}) => {
  const gross = Math.round(line.quantity * line.unitPrice);

  const discount = Math.min(
    gross,
    line.discount ?? Math.round((gross * line.discountPercent) / 100),
  );

  const tax = Math.round(((gross - discount) * line.taxPercent) / 100);

  return { discount, tax, amount: gross - discount + tax };
};

/** Whether the pipeline lets deals use the product (empty lists: any). */
export const productAllowed = (
  pipeline: Pipeline,
  product: Product,
  categoryPath: (categoryId: string | null) => string[],
) => {
  const path = categoryPath(product.categoryId);

  if (pipeline.excludeProductIds.includes(product.id)) return false;

  if (path.some((id) => pipeline.excludeCategoryIds.includes(id))) return false;

  const listed = pipeline.productIds.length || pipeline.productCategoryIds.length;

  return (
    !listed ||
    pipeline.productIds.includes(product.id) ||
    path.some((id) => pipeline.productCategoryIds.includes(id))
  );
};

/** A line's row from its input and core's product, in the deal's currency. */
export const lineValues = (input: LineInput, product: Product | undefined, currency: string) => {
  if (input.productId && !product) {
    throw new ORPCError('BAD_REQUEST', { message: 'No such product' });
  }

  if (product && input.unitPrice === undefined && product.currency !== currency) {
    throw new ORPCError('BAD_REQUEST', {
      message: `${product.name} is priced in ${product.currency}: enter its price in ${currency}`,
    });
  }

  const name = input.name ?? product?.name;

  if (!name) throw new ORPCError('BAD_REQUEST', { message: 'A line needs a product or a name' });

  const unitPrice = input.unitPrice ?? product?.price ?? 0;

  return {
    productId: input.productId ?? null,
    name,
    unit: input.unit ?? product?.unit ?? null,
    quantity: input.quantity,
    unitPrice,
    discountPercent: input.discountPercent,
    taxPercent: input.taxPercent,
    vatApplied: input.vatApplied,
    used: input.used,
    assignedUserId: input.assignedUserId ?? null,
    branchId: input.branchId ?? null,
    departmentId: input.departmentId ?? null,
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    // Pricing restates its own discount once the line is saved (`modules/pricing/deals.ts`).
    pricingDiscount: 0,
    ...lineAmounts({ ...input, unitPrice }),
  };
};

/**
 * Holds the deal until the transaction ends, so changes to its lines go one at a time. A
 * statement after it sees every line the changes before it committed.
 */
export const lockDeal = (tx: Tx, dealId: string) =>
  tx.select({ id: deals.id }).from(deals).where(eq(deals.id, dealId)).for('no key update');

/** Recomputes the deal's totals from its lines, in the same transaction. */
export const refreshTotals = async (tx: Tx, dealId: string) => {
  await lockDeal(tx, dealId);
  await tx
    .update(deals)
    .set({
      totalAmount: sql`coalesce((select sum(amount) from ${dealLines} where deal_id = ${dealId} and used), 0)`,
      unusedAmount: sql`coalesce((select sum(amount) from ${dealLines} where deal_id = ${dealId} and not used), 0)`,
    })
    .where(eq(deals.id, dealId));
};
