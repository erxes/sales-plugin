import { z } from 'zod';
import { BUYER_TYPES, COVER_STATUSES, ORDER_STATUSES, ORDER_TYPES } from '#/db/schema/pos.ts';
import { Amount, PaidAmount, Payments } from '#/modules/pos/schemas.ts';
import { Id, Name, Quantity } from '#/modules/shared.ts';

// What a POS client sends. Every body is parsed here before anything is written.

const Text = z.string().trim().max(2000);
const When = z.coerce.date();

const ClientLine = z.object({
  productId: Id,
  name: Name,
  quantity: Quantity(1_000_000),
  unitPrice: Amount,
  discountPercent: z.number().min(0).max(100).default(0),
  discount: Amount.default(0),
  isPackage: z.boolean().default(false),
  isTake: z.boolean().default(false),
  description: Text.nullish(),
});

export const ClientOrder = Payments.extend({
  /** The client's id for the order: sending it again updates the same order. */
  id: Id,
  number: z.string().trim().min(1).max(50),
  status: z.enum(ORDER_STATUSES).default('new'),
  type: z.enum(ORDER_TYPES).default('take'),
  origin: z.string().trim().max(50).nullish(),
  description: Text.nullish(),
  userId: Id.nullish(),
  buyerType: z.enum(BUYER_TYPES).nullish(),
  buyerId: Id.nullish(),
  slotCode: z.string().trim().max(50).nullish(),
  isPre: z.boolean().default(false),
  createdAt: When,
  paidAt: When.nullish(),
  dueAt: When.nullish(),
  returnInfo: z
    .object({
      cashAmount: Amount.default(0),
      paidAmounts: z.array(PaidAmount).max(30).default([]),
      returnedAt: z.iso.datetime(),
      returnedBy: Id.optional(),
      description: Text.optional(),
    })
    .nullish(),
  deliveryInfo: z.record(z.string(), z.unknown()).nullish(),
  /** The eBarimt receipt the buyer asked for; none: decided from the buyer. */
  billTo: z
    .discriminatedUnion('type', [
      z.object({ type: z.literal('person') }),
      z.object({
        type: z.literal('company'),
        regNo: z
          .string()
          .trim()
          .regex(/^\d{7,12}$/),
      }),
    ])
    .nullish(),
  lines: z.array(ClientLine).max(500),
  /** The loyalty coupon on the order, checked at `/coupons/check`; redeemed once the order is paid. */
  couponCode: z.string().trim().min(1).max(100).nullish(),
  /**
   * The buyer's discount voucher picked on the order, checked at `/vouchers/check`: held for it
   * while open, used once it is paid. None lets go of the one it held.
   */
  voucherId: Id.nullish(),
});

export type ClientOrder = z.infer<typeof ClientOrder>;

export const PushOrders = z.object({ orders: z.array(ClientOrder).min(1).max(100) });

/** An order the till cancelled before it was paid: the client's id, and the cashier. */
export const CancelOrder = z.object({ id: Id, userId: Id.nullish() });

const CoverDetail = z.object({
  paidType: z.string().trim().min(1).max(50),
  paidSummary: z
    .array(
      z.object({
        kind: z.string().max(50),
        kindOfVal: z.number(),
        value: z.number(),
        amount: z.number(),
      }),
    )
    .max(100)
    .default([]),
  paidDetail: z.record(z.string(), z.unknown()).optional(),
  terminalResults: z
    .array(
      z.object({
        id: z.string().max(100),
        bank: z.string().max(100),
        response: z.string().max(10_000).optional(),
        createdAt: z.iso.datetime(),
      }),
    )
    .max(500)
    .optional(),
});

export const PushCover = z.object({
  id: Id,
  status: z.enum(COVER_STATUSES).default('new'),
  beginAt: When.nullish(),
  endAt: When.nullish(),
  description: Text.nullish(),
  userId: Id.nullish(),
  details: z.array(CoverDetail).max(50).default([]),
});

const BuyerText = z.string().trim().max(200);

export const PosBuyerSearch = z.object({
  kind: z.enum(['customer', 'company']),
  search: BuyerText.min(1),
});

export const PosBuyerCreate = z
  .object({
    firstName: BuyerText.min(1),
    lastName: BuyerText.optional(),
    primaryPhone: BuyerText.optional(),
    primaryEmail: z.email().optional(),
  })
  .refine((buyer) => Boolean(buyer.primaryPhone ?? buyer.primaryEmail), {
    message: 'Give a phone or an email',
    path: ['primaryPhone'],
  });

/** `POST /pos-client/remainders`: the products to count in Erkhet, by the POS's account and location. */
export const PosRemainderQuery = z.object({ productIds: z.array(Id).min(1).max(100) });
