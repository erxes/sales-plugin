import { DeliveryInfo, PosCouponChecked, PosPricing } from '@sales/api/pos-client';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  BILL_TYPES,
  BUYER_TYPES,
  ITEM_STATUSES,
  ORDER_STATUSES,
  ORDER_TYPES,
  orderItems,
  orders,
} from '#/db/schema.ts';

// What the till sends about orders, and the orders the hub answers with. Amounts are whole minor
// units of the POS's currency.

export const Amount = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const Text = z.string().trim().max(2000);
const Id = z.string().trim().min(1).max(100);

export const PaidAmount = z.object({
  type: z.string().trim().min(1).max(50),
  amount: Amount,
  info: z.record(z.string(), z.unknown()).optional(),
});

export type PaidAmount = z.infer<typeof PaidAmount>;

/** Why a pricing plan priced a line: the plan, and for a scheduled one its window and moment. */
const PricingReason = PosPricing.shape.lines.element.shape.reasons.element;

/**
 * One part of a line's discount, as a percent of its list amount: what the POS's pricing plans
 * give, what a coupon gives, or the cashier's direct discount.
 */
export const LineDiscount = z.object({
  kind: z.enum(['pricing', 'coupon', 'direct']),
  percent: z.number(),
  /** The plans' names, or the coupon's campaign. */
  title: z.string().nullable(),
  reasons: z.array(PricingReason).optional(),
});

export type LineDiscount = z.infer<typeof LineDiscount>;

/** What went back to the buyer of a returned sale. */
const ReturnInfo = z.object({
  cashAmount: Amount,
  paidAmounts: z.array(PaidAmount),
  returnedAt: z.string(),
  returnedBy: z.string(),
  description: z.string().optional(),
});

export type ReturnInfo = z.infer<typeof ReturnInfo>;

/** An order as the hub keeps it. */
export const OrderRow = createSelectSchema(orders, {
  paidAmounts: z.array(PaidAmount),
  deliveryInfo: DeliveryInfo.nullable(),
  returnInfo: ReturnInfo.nullable(),
});

/** A line as the hub keeps it. */
const OrderItemRow = createSelectSchema(orderItems, { discounts: z.array(LineDiscount) });

/** An order with its lines, in the till's order. */
export const OrderWithItems = OrderRow.extend({ items: z.array(OrderItemRow) });

/** A line as the hub prices it, before it has an order: a new one has no id yet, nor a tax. */
export const PricedLine = OrderItemRow.omit({
  id: true,
  orderId: true,
  position: true,
  createdAt: true,
  taxInfo: true,
}).extend({ id: Id.optional() });

/** The cart priced as saving it would, and why a coupon or the pricing plans did not price it. */
export const OrderPreview = z.object({
  lines: z.array(PricedLine),
  total: z.int(),
  coupon: PosCouponChecked.nullable(),
  couponError: z.string().nullable(),
  /** The sales API could not be asked: the cart is at the config's prices. */
  pricingSkipped: z.boolean(),
});

export const ItemInput = z.object({
  /** A line already on the order keeps its id; a new one has the till's draft id or none. */
  id: Id.optional(),
  productId: Id,
  quantity: z.number().positive().max(1_000_000),
  isTake: z.boolean().default(false),
  description: Text.nullish(),
  status: z.enum(ITEM_STATUSES).optional(),
});

export type ItemInput = z.infer<typeof ItemInput>;

/** The cart the till saves as an order: new without `id`, the same order again with it. */
export const OrderInput = z.object({
  id: Id.optional(),
  type: z.enum(ORDER_TYPES).default('eat'),
  items: z.array(ItemInput).min(1).max(500),
  slotCode: z.string().trim().max(50).nullish(),
  description: Text.nullish(),
  isPre: z.boolean().default(false),
  dueAt: z.coerce.date().nullish(),
  buyerType: z.enum(BUYER_TYPES).nullish(),
  buyerId: Id.nullish(),
  buyerName: z.string().trim().max(200).nullish(),
  deliveryInfo: DeliveryInfo.nullish(),
  /** The cashier's discount on the order, within their limit in the POS's permission settings. */
  directDiscount: z.number().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  directIsAmount: z.boolean().default(false),
  /** A loyalty coupon's code: checked online whenever the order is priced. */
  couponCode: z.string().trim().min(1).max(100).nullish(),
  /** Which button saved it: `order` sends it to the kitchen, `pay` only keeps it for payment. */
  buttonType: z.enum(['order', 'pay', 'customer', 'kitchen', 'finish']).default('order'),
});

export type OrderInput = z.infer<typeof OrderInput>;

export const OrderId = z.object({ id: Id });

/** An order to delete, with the POS's order password when it has one. */
export const CancelInput = OrderId.extend({ password: z.string().max(100).optional() });

export const AddPayment = z.object({
  id: Id,
  cashAmount: Amount.default(0),
  mobileAmount: Amount.default(0),
  paidAmounts: z.array(PaidAmount).max(30).default([]),
});

export const Settle = z.object({
  id: Id,
  billType: z.enum(BILL_TYPES).default('person'),
  /** A company's registration number, for its eBarimt receipt. */
  registerNumber: z
    .string()
    .trim()
    .regex(/^\d{7,12}$/, 'Регистрийн дугаар 7-12 оронтой тоо байна')
    .nullish(),
  companyName: z.string().trim().max(300).nullish(),
  /** A person's eBarimt consumer number, for their receipt. */
  consumerNo: z
    .string()
    .trim()
    .regex(/^\d{8}$/, 'Хэрэглэгчийн дугаар 8 оронтой тоо байна')
    .nullish(),
});

export const ReturnInput = z.object({
  id: Id,
  cashAmount: Amount.default(0),
  paidAmounts: z.array(PaidAmount).max(30).default([]),
  description: Text.optional(),
});

export const OrderFilter = z.object({
  search: z.string().trim().max(100).optional(),
  statuses: z.array(z.enum(ORDER_STATUSES)).max(ORDER_STATUSES.length).optional(),
  types: z.array(z.enum(ORDER_TYPES)).max(ORDER_TYPES.length).optional(),
  /** Paid orders only, or unpaid only. */
  paid: z.boolean().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  userId: Id.optional(),
  slotCode: z.string().trim().max(50).optional(),
  /** Orders due in this range. */
  dueFrom: z.coerce.date().optional(),
  dueTo: z.coerce.date().optional(),
  /** Leaves pre-orders out. */
  excludePre: z.boolean().optional(),
  sortField: z.enum(['createdAt', 'updatedAt']).default('createdAt'),
  sortDirection: z.enum(['asc', 'desc']).default('desc'),
  page: z.int().min(1).default(1),
  perPage: z.int().min(1).max(200).default(20),
});
