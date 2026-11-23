import type { Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import type { pipelines } from '#/db/schema/pipelines.ts';
import { columnsOf } from '#/modules/shared.ts';
import { restateBaseAmounts } from './rates.service.ts';
import type { LineInput } from './schemas.ts';

type Pipeline = typeof pipelines.$inferSelect;

/** A line's price and its discounts, as `sales_deal_lines` keeps them. */
type LineMoney = Pick<
  typeof dealLines.$inferSelect,
  | 'quantity'
  | 'unitPrice'
  | 'discountPercent'
  | 'manualDiscount'
  | 'pricingDiscount'
  | 'couponDiscount'
  | 'voucherDiscount'
  | 'taxPercent'
>;

/**
 * The money on a line, in the smallest unit: gross − discount + tax. The member's own discount,
 * the pricing plans', the coupon's and the vouchers' add up, and together never pass the gross.
 */
export const lineAmounts = (line: LineMoney) => {
  const gross = Math.round(line.quantity * line.unitPrice);

  const manualDiscount = Math.min(
    gross,
    line.discountPercent > 0
      ? Math.round((gross * line.discountPercent) / 100)
      : line.manualDiscount,
  );

  const discount = Math.min(
    gross,
    manualDiscount + line.pricingDiscount + line.couponDiscount + line.voucherDiscount,
  );

  const tax = Math.round(((gross - discount) * line.taxPercent) / 100);

  return { manualDiscount, discount, tax, amount: gross - discount + tax };
};

/** What the coupon and vouchers take off, set to none: the line as it is before them. */
const NO_OFFERS = { couponDiscount: 0, voucherDiscount: 0 };

/**
 * The line's amount before the coupon and the vouchers take anything off: what their minimum
 * and maximum spend count, so neither depends on the other.
 */
export const amountBeforeOffers = (line: LineMoney) =>
  lineAmounts({ ...line, ...NO_OFFERS }).amount;

/** The lines without the coupon's and the vouchers' discounts, as a copy of the deal starts. */
export const withoutOffers = <T extends LineMoney>(lines: T[]) =>
  lines.map((line) => ({ ...line, ...NO_OFFERS, ...lineAmounts({ ...line, ...NO_OFFERS }) }));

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

/**
 * A line's row from its input and core's product. It is in the currency the input names, else the
 * product's, else the deal's; a product's price counts only in the product's own currency.
 */
export const lineValues = (
  input: LineInput,
  product: Product | undefined,
  dealCurrency: string,
) => {
  if (input.productId && !product) {
    throw new ORPCError('BAD_REQUEST', { message: 'No such product' });
  }

  const currency = input.currency ?? product?.currency ?? dealCurrency;

  if (product && input.unitPrice === undefined && product.currency !== currency) {
    throw new ORPCError('BAD_REQUEST', {
      message: `${product.name} is priced in ${product.currency}: enter its price in ${currency}`,
    });
  }

  const name = input.name ?? product?.name;

  if (!name) throw new ORPCError('BAD_REQUEST', { message: 'A line needs a product or a name' });

  const unitPrice = input.unitPrice ?? product?.price ?? 0;
  // Pricing, the coupon and the vouchers restate their own discounts once the line is saved.
  const money = { ...input, unitPrice, pricingDiscount: 0, couponDiscount: 0, voucherDiscount: 0 };

  return {
    productId: input.productId ?? null,
    name,
    unit: input.unit ?? product?.unit ?? null,
    currency,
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
    pricingDiscount: 0,
    couponDiscount: 0,
    voucherDiscount: 0,
    ...lineAmounts(money),
  };
};

/**
 * Holds the deal until the transaction ends, so changes to its lines go one at a time. A
 * statement after it sees every line the changes before it committed.
 */
export const lockDeal = (tx: Tx, dealId: string) =>
  tx.select({ id: deals.id }).from(deals).where(eq(deals.id, dealId)).for('no key update');

/** The deal's lines in their order. */
export const linesOf = (tx: Tx, dealId: string) =>
  tx
    .select(columnsOf(dealLines))
    .from(dealLines)
    .where(eq(dealLines.dealId, dealId))
    .orderBy(asc(dealLines.order), asc(dealLines.createdAt));

/** The deal's lines in its own currency: what its receipts and plans count. */
export const inDealCurrency = (dealId: string, currency: string) =>
  and(eq(dealLines.dealId, dealId), eq(dealLines.currency, currency));

// A line the deal holds no rate for has no `baseAmount`, so it adds nothing yet.
const sumOf = (used: boolean) =>
  sql<number>`coalesce((select sum(${dealLines.baseAmount}) from ${dealLines} where ${dealLines.dealId} = ${deals.id} and ${dealLines.used} = ${used}), 0)`;

/**
 * Restates each line's amount in the deal's currency, then the deal's totals from them, in the
 * same transaction: lines in other currencies count at the deal's rates for them.
 */
export const refreshTotals = async (tx: Tx, dealId: string) => {
  await lockDeal(tx, dealId);
  await restateBaseAmounts(tx, dealId);
  await tx
    .update(deals)
    .set({ totalAmount: sumOf(true), unusedAmount: sumOf(false) })
    .where(eq(deals.id, dealId));
};
