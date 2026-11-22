import { asc, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { posOrderLines, type posOrders } from '#/db/schema/pos.ts';
import type { ClientOrder } from './schemas.ts';
import { pickedVoucherOf } from './vouchers.ts';

// A paid order is a sale: eBarimt and Erkhet have it as it was paid. A POS client pushing it
// again may move it along (status, kitchen and delivery details) or return it, but never
// change what was sold, for how much, to whom or when, and a returned order stays returned.
// Its payments are the office's to correct (`posOrders.changePayments`), so a push leaves
// them as they are; a field the push leaves out keeps its value.

/** A push may change these on a paid order; the rest of the order stays as paid. */
export const AFTER_PAID = [
  'status',
  'type',
  'origin',
  'description',
  'userId',
  'slotCode',
  'isPre',
  'dueAt',
  'returnInfo',
  'deliveryInfo',
] as const satisfies (keyof ClientOrder)[];

type Stored = Pick<
  typeof posOrders.$inferSelect,
  'id' | 'number' | 'status' | 'paidAt' | 'buyerType' | 'buyerId' | 'billTo'
>;

type PricedLine = { productId: string; quantity: number; unitPrice: number; discount: number };

const sameLines = (stored: PricedLine[], pushed: PricedLine[]) =>
  stored.length === pushed.length &&
  stored.every((line, index) => {
    const other = pushed[index];

    return (
      other !== undefined &&
      line.productId === other.productId &&
      line.quantity === other.quantity &&
      line.unitPrice === other.unitPrice &&
      line.discount === other.discount
    );
  });

const billToText = (billTo: ClientOrder['billTo']) =>
  billTo ? (billTo.type === 'company' ? `company:${billTo.regNo}` : 'person') : '';

/**
 * Why a push can't change the paid order: what it would change, or null when it keeps the sale.
 * Call it with the order's row locked.
 */
export const paidChange = async (
  tx: Tx,
  stored: Stored,
  order: ClientOrder,
  priced: { lines: PricedLine[] },
) => {
  if (stored.status === 'return' && order.status !== 'return') {
    return `Order ${stored.number} was returned, and stays returned`;
  }

  const lines = await tx
    .select({
      productId: posOrderLines.productId,
      quantity: posOrderLines.quantity,
      unitPrice: posOrderLines.unitPrice,
      discount: posOrderLines.discount,
    })
    .from(posOrderLines)
    .where(eq(posOrderLines.orderId, stored.id))
    .orderBy(asc(posOrderLines.order));

  // The voucher it was paid with; a return gave it back, so a returned order has none to keep.
  const voucherChanged =
    stored.status !== 'return' &&
    (await pickedVoucherOf(tx, stored.id)) !== (order.voucherId ?? null);

  const changed = [
    stored.number !== order.number && 'number',
    stored.paidAt?.getTime() !== order.paidAt?.getTime() && 'payment time',
    !sameLines(lines, priced.lines) && 'lines',
    ((stored.buyerType ?? null) !== (order.buyerType ?? null) ||
      (stored.buyerId ?? null) !== (order.buyerId ?? null)) &&
      'buyer',
    billToText(stored.billTo) !== billToText(order.billTo) && 'receipt buyer',
    voucherChanged && 'voucher',
  ].filter((what) => typeof what === 'string');

  return changed.length
    ? `Order ${stored.number} is paid, so its ${changed.join(', ')} can't change: return it and take a new order`
    : null;
};
