import { EbarimtLineTaxInfo, EbarimtTaxInfo } from '@erxes/core-contract';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { BUYER_TYPES, ORDER_STATUSES, ORDER_TYPES } from '#/db/schema/pos.ts';
import { COVER_STATUSES } from '#/db/schema/posCovers.ts';
import { Amount, CoverDetail, DeliveryInfo, ReturnInfo } from '#/db/schema/posPayments.ts';
import { Payments } from '#/modules/pos/schemas.ts';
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
  /** The line's exception to its order's `taxInfo`; none: taxed as the order. */
  taxInfo: EbarimtLineTaxInfo.nullish(),
});

/**
 * A receipt the till issued at the shop's PosAPI, or its return, as the till keeps it. Its ids
 * are the till's; `returnOfId` names the till's receipt a return gives back.
 */
export const TillReceipt = createInsertSchema(ebarimtReceipts)
  .pick({
    kind: true,
    status: true,
    type: true,
    customerTin: true,
    customerName: true,
    consumerNo: true,
    totalAmount: true,
    totalVat: true,
    totalCityTax: true,
    billId: true,
    billDate: true,
    lottery: true,
    qrData: true,
    error: true,
    request: true,
    response: true,
  })
  .extend({
    id: Id,
    ebarimtId: Id.nullish(),
    returnOfId: Id.nullish(),
    inactiveAt: When.nullish(),
  });

export type TillReceipt = z.infer<typeof TillReceipt>;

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
  returnInfo: ReturnInfo.nullish(),
  deliveryInfo: DeliveryInfo.nullish(),
  /** How the till taxed it when it was paid, by core's eBarimt (`receiptTax`); none: untaxed. */
  taxInfo: EbarimtTaxInfo.nullish(),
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
  /**
   * The eBarimt receipts and returns the till issued for the order at its shop's PosAPI, pushed
   * again whenever one changes. Sales sends a POS order none of its own.
   */
  receipts: z.array(TillReceipt).max(20).default([]),
});

export type ClientOrder = z.infer<typeof ClientOrder>;

export const PushOrders = z.object({ orders: z.array(ClientOrder).min(1).max(100) });

/** An order the till cancelled before it was paid: the client's id, and the cashier. */
export const CancelOrder = z.object({ id: Id, userId: Id.nullish() });

export const PushCover = z.object({
  id: Id,
  status: z.enum(COVER_STATUSES).default('new'),
  beginAt: When.nullish(),
  endAt: When.nullish(),
  description: Text.nullish(),
  userId: Id.nullish(),
  details: z.array(CoverDetail).max(50).default([]),
});

/** The sent-back cash-ups the hub has dealt with, by its own ids. */
export const ReopenedAck = z.object({ ids: z.array(Id).max(1000) });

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

/** `POST /pos-client/remainders`: the products whose stock the till shows. */
export const PosRemainderQuery = z.object({ productIds: z.array(Id).min(1).max(100) });

/** `POST /pos-client/stock/take`: the order, by the till's id, it is about to close. */
export const PosStockTake = z.object({ id: Id });

/** `POST /pos-client/invoices`: an invoice for the till's unpaid order, through one of its gateways. */
export const TillInvoiceCreate = z.object({
  /** The till's id for the order: the invoice's reference. */
  orderId: Id,
  number: z.string().trim().min(1).max(50),
  amount: Amount.min(1),
  gatewayId: Id,
});

/** `POST /pos-client/invoices/check` and `/invoices/cancel`: one of the till's invoices. */
export const TillInvoiceRef = z.object({ id: Id });
