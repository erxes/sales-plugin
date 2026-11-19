import { z } from 'zod';
import {
  type BillTo,
  BUYER_TYPES,
  ORDER_STATUSES,
  ORDER_TYPES,
  type posOrderLines,
  type posOrders,
} from '#/db/schema/pos.ts';
import {
  Bool,
  type Context,
  type Converted,
  firstTime,
  Id,
  invalid,
  Json,
  JsonList,
  mapOne,
  Num,
  Text,
  toMinor,
  When,
} from './common.ts';

/**
 * Old POS orders: the office's `pos_orders` (items inside) and the POS client's own copy
 * (`posclient_orders`, items in `posclient_order_items`), which names its POS by token only.
 */

const LegacyItem = z.object({
  id: Id,
  productId: Text,
  count: Num,
  unitPrice: Num,
  discountPercent: Num,
  discountAmount: Num,
  isPackage: Bool,
  isTake: Bool,
  description: Text,
  createdAt: When,
});

const LegacyOrder = z.object({
  id: Id,
  number: Text,
  status: Text,
  type: Text,
  origin: Text,
  description: Text,
  userId: Text,
  branchId: Text,
  departmentId: Text,
  customerType: Text,
  customerId: Text,
  slotCode: Text,
  isPre: Bool,
  totalAmount: Num,
  cashAmount: Num,
  mobileAmount: Num,
  paidAmounts: JsonList,
  paidDate: When,
  dueDate: When,
  deliveryInfo: Json,
  billType: Text,
  registerNumber: Text,
  convertDealId: Text,
  createdAt: When,
  modifiedAt: When,
  updatedAt: When,
});

type LegacyOrderDoc = z.infer<typeof LegacyOrder>;

export type OrderRow = typeof posOrders.$inferInsert;

export type OrderLineRow = typeof posOrderLines.$inferInsert;

/** Who the receipt was for: `1` a person, `3` a company by its number; `9` (no receipt) is none. */
const billTo = (order: LegacyOrderDoc): BillTo | null => {
  if (order.billType === '1') return { type: 'person' };

  if (order.billType === '3' && order.registerNumber) {
    return { type: 'company', regNo: order.registerNumber };
  }

  return null;
};

/** The core customer, company or member who bought; a web shop's visitor (`mk-web-…`) is none. */
const buyer = (
  order: LegacyOrderDoc,
  context: Context,
): { buyerType: (typeof BUYER_TYPES)[number] | null; buyerId: string | null } => {
  const type = BUYER_TYPES.find((value) => value === order.customerType) ?? 'customer';

  return order.customerId && order.customerType !== 'visitor'
    ? { buyerType: type, buyerId: context.mapId(type, order.customerId) }
    : { buyerType: null, buyerId: null };
};

export const convertOrderLines = (
  items: unknown[],
  orderId: string,
  context: Context,
  productName: (productId: string) => string | null,
): { rows: OrderLineRow[]; skipped: number } => {
  const rows = items.flatMap((item, index): OrderLineRow[] => {
    const parsed = LegacyItem.safeParse(item);

    if (!parsed.success || !parsed.data.productId) return [];

    const line = parsed.data;
    const productId = context.mapId('product', line.productId ?? '');
    const quantity = line.count ?? 1;
    const unitPrice = toMinor(line.unitPrice, context.currency);
    const discount = toMinor(line.discountAmount, context.currency);

    return [
      {
        id: line.id,
        orgId: context.orgId,
        orderId,
        productId,
        name: productName(productId) ?? line.description ?? 'Product',
        quantity,
        unitPrice,
        discountPercent: line.discountPercent ?? 0,
        discount,
        amount: Math.round(quantity * unitPrice) - discount,
        isPackage: line.isPackage,
        isTake: line.isTake,
        description: line.description,
        order: index,
        createdAt: firstTime(line.id, line.createdAt),
      },
    ];
  });

  return { rows, skipped: items.length - rows.length };
};

export const convertOrder = (
  doc: unknown,
  context: Context,
  posId: string,
): Converted<OrderRow> => {
  const parsed = LegacyOrder.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const order = parsed.data;
  const status = ORDER_STATUSES.find((value) => value === (order.status ?? 'new'));
  const type = ORDER_TYPES.find((value) => value === (order.type ?? 'take'));

  if (!status) return { skip: `unknown status ${order.status}` };

  if (!type) return { skip: `unknown type ${order.type}` };

  const money = (amount: number | null) => toMinor(amount, context.currency);

  return {
    notes: order.customerType === 'visitor' ? ['web visitor: no buyer, delivery info kept'] : [],
    row: {
      id: order.id,
      orgId: context.orgId,
      posId,
      clientId: order.id,
      number: order.number ?? order.id,
      status,
      type,
      origin: order.origin,
      description: order.description,
      userId: mapOne(context, 'user', order.userId),
      branchId: mapOne(context, 'unit', order.branchId),
      departmentId: mapOne(context, 'unit', order.departmentId),
      ...buyer(order, context),
      slotCode: order.slotCode,
      isPre: order.isPre,
      totalAmount: money(order.totalAmount),
      cashAmount: money(order.cashAmount),
      mobileAmount: money(order.mobileAmount),
      paidAmounts: order.paidAmounts.flatMap((paid) => {
        const kind = Text.parse(paid.type);

        return kind
          ? [
              {
                type: kind,
                amount: money(Num.parse(paid.amount)),
                info: Json.parse(paid.info) ?? undefined,
              },
            ]
          : [];
      }),
      currency: context.currency,
      paidAt: order.paidDate,
      dueAt: order.dueDate,
      deliveryInfo: order.deliveryInfo,
      billTo: billTo(order),
      dealId: order.convertDealId,
      createdAt: firstTime(order.id, order.createdAt),
      updatedAt: firstTime(order.id, order.modifiedAt, order.updatedAt, order.createdAt),
    },
  };
};
