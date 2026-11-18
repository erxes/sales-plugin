import { and, asc, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import type { CONTENT_TYPES } from '#/db/schema/ebarimt.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { posOrderLines, posOrders } from '#/db/schema/pos.ts';
import type { ReceiptContent } from './build.ts';
import type { BuyerSource } from './buyer.ts';

/** What a receipt is built from: the sale as it is now. */
export interface Sale {
  currency: string;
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
});

/** The deal's used lines as a sale; null when the deal is gone. */
const dealSale = (orgId: string, dealId: string) =>
  withOrg(orgId, async (tx): Promise<Sale | null> => {
    const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));

    if (!deal) return null;

    const lines = await tx
      .select()
      .from(dealLines)
      .where(and(eq(dealLines.dealId, dealId), eq(dealLines.used, true)))
      .orderBy(asc(dealLines.order), asc(dealLines.createdAt));

    return {
      currency: deal.currency,
      content: {
        number: deal.number,
        date: new Date(),
        payments: deal.payments,
        customerId: deal.customerId,
        companyId: deal.companyId,
        properties: deal.properties,
        lines: lines.map(lineOf),
      },
    };
  });

/** The POS order with its lines as a sale; null when it is gone. */
const orderSale = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx): Promise<Sale | null> => {
    const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId));

    if (!order) return null;

    const lines = await tx
      .select()
      .from(posOrderLines)
      .where(eq(posOrderLines.orderId, orderId))
      .orderBy(asc(posOrderLines.order));

    return {
      currency: order.currency,
      content: {
        number: order.number,
        date: order.paidAt ?? new Date(),
        payments: paymentsOf(order),
        customerId: order.buyerType === 'customer' ? order.buyerId : null,
        companyId: order.buyerType === 'company' ? order.buyerId : null,
        properties: {},
        billTo: order.billTo,
        lines: lines.map(lineOf),
      },
    };
  });

/** The deal or POS order a receipt is for, read in its own transaction. */
export const saleOf = (
  orgId: string,
  receipt: { contentType: (typeof CONTENT_TYPES)[number]; contentId: string },
) =>
  receipt.contentType === 'deal'
    ? dealSale(orgId, receipt.contentId)
    : orderSale(orgId, receipt.contentId);
