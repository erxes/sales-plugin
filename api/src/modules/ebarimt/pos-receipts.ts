import { asc, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { issueReceipt } from './issue.ts';
import { returnReceipts } from './return.ts';

/** The paid order with its lines; null when it is gone. */
const orderOf = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId));

    if (!order) return null;

    const lines = await tx
      .select()
      .from(posOrderLines)
      .where(eq(posOrderLines.orderId, orderId))
      .orderBy(asc(posOrderLines.order));

    return { order, lines };
  });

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

/** Issues the POS order's receipt for `key`; see `issueReceipt`. */
export const issuePosReceipt = async (
  orgId: string,
  input: { orderId: string; key: string; userId: string | null },
) => {
  const sale = await orderOf(orgId, input.orderId);

  if (!sale) return null;

  const { order, lines } = sale;

  return issueReceipt(orgId, {
    contentType: 'pos_order',
    contentId: order.id,
    key: input.key,
    stageId: null,
    userId: input.userId,
    currency: order.currency,
    content: {
      number: order.number,
      date: order.paidAt ?? new Date(),
      payments: paymentsOf(order),
      customerId: order.buyerType === 'customer' ? order.buyerId : null,
      companyId: order.buyerType === 'company' ? order.buyerId : null,
      properties: {},
      billTo: order.billTo,
      lines: lines.map((line) => ({
        id: line.id,
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discount: line.discount,
        amount: line.amount,
      })),
    },
  });
};

/** What a saved POS order asks of eBarimt: a receipt once paid, a return once returned. */
export type PosReceiptAction = 'put' | 'return';

/** Runs the order's receipt work after its transaction committed; a failure is only logged. */
export const runPosReceipt = async (
  orgId: string,
  orderId: string,
  action: PosReceiptAction,
  userId: string | null,
) => {
  const key = `pos_order:${orderId}:${action === 'put' ? 'paid' : 'returned'}`;

  try {
    await (action === 'put'
      ? issuePosReceipt(orgId, { orderId, key, userId })
      : returnReceipts(orgId, { contentType: 'pos_order', contentId: orderId, key, userId }));
  } catch (error) {
    logger.error({ err: error, orgId, orderId }, 'eBarimt receipt for the POS order failed');
  }
};
