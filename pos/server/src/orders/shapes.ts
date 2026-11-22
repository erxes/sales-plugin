import type { PosPricing } from '@sales/api/pos-client';
import { z } from 'zod';
import {
  BILL_TYPES,
  BUYER_TYPES,
  ITEM_STATUSES,
  ORDER_STATUSES,
  ORDER_TYPES,
} from '#/db/schema.ts';

// What the till sends about orders. Amounts are whole minor units of the POS's currency.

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
export type PricingReason = z.infer<typeof PosPricing>['lines'][number]['reasons'][number];

/**
 * One part of a line's discount, as a percent of its list amount: what the POS's pricing plans
 * give, what a coupon gives, or the cashier's direct discount.
 */
export interface LineDiscount {
  kind: 'pricing' | 'coupon' | 'direct';
  percent: number;
  /** The plans' names, or the coupon's campaign. */
  title: string | null;
  reasons?: PricingReason[];
}

export interface ReturnInfo {
  cashAmount: number;
  paidAmounts: PaidAmount[];
  returnedAt: string;
  returnedBy: string;
  description?: string;
}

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
  deliveryInfo: z.record(z.string(), z.unknown()).nullish(),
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
