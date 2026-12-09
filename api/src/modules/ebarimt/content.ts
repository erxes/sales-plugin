import { and, asc, eq, inArray } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import type { CONTENT_TYPES } from '#/db/schema/ebarimt.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { inDealCurrency } from '#/modules/deals/lines.service.ts';
import { pipelines, stages, type PaymentType } from '#/db/schema/pipelines.ts';
import type { posOrders } from '#/db/schema/pos.ts';
import type { ReceiptContent } from './build.ts';
import type { BuyerSource } from './buyer.ts';
import { taxOfLines } from './tax.ts';

/** What a receipt is built from: the sale as it is now. */
export interface Sale {
  currency: string;
  /** The eBarimt config its POS or pipeline picked; null: the organisation's default. */
  ebarimtId: string | null;
  content: ReceiptContent & BuyerSource;
}

/** Paid amounts by payment type: cash, mobile and the POS's own types. */
export const paymentsOf = (order: typeof posOrders.$inferSelect) => {
  const payments: Record<string, number> = {};

  const add = (type: string, amount: number) => {
    if (amount > 0) payments[type] = (payments[type] ?? 0) + amount;
  };

  add('cash', order.cashAmount);
  add('mobile', order.mobileAmount);

  for (const paid of order.paidAmounts) add(paid.type, paid.amount);

  return payments;
};

const lineOf = (line: ReceiptContent['lines'][number]) => ({
  id: line.id,
  productId: line.productId,
  name: line.name,
  quantity: line.quantity,
  unitPrice: line.unitPrice,
  discount: line.discount,
  amount: line.amount,
  taxInfo: line.taxInfo,
});

/** The payment types whose share takes no receipt. */
const unreceipted = (types: PaymentType[]) =>
  types.filter((type) => type.skipEbarimt).map((type) => type.type);

/** The deal's used lines in its currency as a sale; null when the deal is gone. */
const dealSale = (orgId: string, dealId: string) =>
  withOrg(orgId, async (tx): Promise<Sale | null> => {
    const [found] = await tx
      .select({
        deal: deals,
        paymentTypes: pipelines.paymentTypes,
        ebarimtId: pipelines.ebarimtId,
      })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(eq(deals.id, dealId));

    if (!found) return null;

    const { deal } = found;

    const lines = await tx
      .select()
      .from(dealLines)
      .where(and(inDealCurrency(dealId, deal.currency), eq(dealLines.used, true)))
      .orderBy(asc(dealLines.order), asc(dealLines.createdAt));

    return {
      currency: deal.currency,
      ebarimtId: found.ebarimtId,
      content: {
        number: deal.number,
        date: new Date(),
        payments: deal.payments,
        unreceipted: unreceipted(found.paymentTypes),
        customerId: deal.customerId,
        companyId: deal.companyId,
        properties: deal.properties,
        lines: lines.map(lineOf),
      },
    };
  });

/**
 * The deal a receipt is for, read in its own transaction; null when it is gone, and for a POS
 * order's, which its till issues at its shop's PosAPI.
 */
export const saleOf = (
  orgId: string,
  receipt: { contentType: (typeof CONTENT_TYPES)[number]; contentId: string },
) => (receipt.contentType === 'deal' ? dealSale(orgId, receipt.contentId) : Promise.resolve(null));

/**
 * Taxes the deal's lines by core's eBarimt (config `ebarimtId`, else the default) as they are now,
 * and keeps the answer on the deal and its lines: the receipt, Erkhet and whoever reads the deal
 * then see one tax. Call it outside a transaction.
 */
export const taxDeal = async (
  orgId: string,
  dealId: string,
  ebarimtId: string | null,
  lines: { id: string; productId: string | null }[],
) => {
  const tax = await taxOfLines(
    orgId,
    ebarimtId,
    lines.map((line) => line.productId),
  );

  // One write for each exception, and one for the lines taxed as the deal.
  const byTax = Map.groupBy(
    lines.map((line, index) => ({ id: line.id, taxInfo: tax.lines[index] ?? null })),
    (line) => JSON.stringify(line.taxInfo),
  );

  await withOrg(orgId, async (tx) => {
    await tx.update(deals).set({ taxInfo: tax.taxInfo }).where(eq(deals.id, dealId));
    await Promise.all(
      [...byTax.values()].map((same) =>
        tx
          .update(dealLines)
          .set({ taxInfo: same[0]?.taxInfo ?? null })
          .where(
            inArray(
              dealLines.id,
              same.map((line) => line.id),
            ),
          ),
      ),
    );
  });

  return tax;
};
