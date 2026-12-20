import {
  primaryKey,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type { LineDiscount, PaidAmount, ReturnInfo } from '#/orders/shapes.ts';
import type { CoverDetail, DeliveryInfo, ReceiptTax, TillInvoice } from '@sales/api/pos-client';
import type { LogChange } from '#/logs/shapes.ts';

/** A POS this hub sells for: the token erxes showed once, and the config it last pulled. */
export const poses = sqliteTable('poses', {
  id: text().primaryKey(),
  name: text().notNull(),
  token: text().notNull(),
  /** `/pos-client/config` as sent; read back through `ClientConfig` (`configs/stored.ts`). */
  config: text({ mode: 'json' }).notNull(),
  /** The config's `pos.configRevision`: erxes' revision moving past it pulls the config again. */
  revision: integer(),
  pulledAt: integer({ mode: 'timestamp_ms' }).notNull(),
});

/**
 * What the POS can sell of a product, from core's stock (or Erkhet's), as the hub last fetched it,
 * less what the hub sold since: a copy for when the internet is down. The till shows it and, with
 * `checkRemainder`, sells no more than it; online, core takes each order's goods as it closes.
 */
export const remainders = sqliteTable(
  'remainders',
  {
    posId: text()
      .notNull()
      .references(() => poses.id, { onDelete: 'cascade' }),
    productId: text().notNull(),
    remainder: real().notNull(),
    /** By Erkhet account and location. */
    places: text({ mode: 'json' })
      .$type<{ account: string; location: string; remainder: number }[]>()
      .notNull(),
    fetchedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.posId, t.productId] })],
);

/** A cashier signed in on a device: the till keeps the token, the hub its hash. */
export const sessions = sqliteTable('sessions', {
  tokenHash: text().primaryKey(),
  posId: text()
    .notNull()
    .references(() => poses.id, { onDelete: 'cascade' }),
  userId: text().notNull(),
  createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
});

export const ORDER_STATUSES = [
  'new',
  'doing',
  'reDoing',
  'done',
  'complete',
  'pending',
  'return',
] as const;

export const ORDER_TYPES = ['take', 'eat', 'save', 'delivery', 'spend', 'loss', 'reject'] as const;

/** Order types that sell; the rest take stock out with nothing paid. */
export const SALE_TYPES: readonly (typeof ORDER_TYPES)[number][] = [
  'take',
  'eat',
  'save',
  'delivery',
];

/** The kitchen's progress on a line: just ordered, cooking, ready. */
export const ITEM_STATUSES = ['new', 'confirm', 'done'] as const;

/** The eBarimt receipt the buyer takes: a person's, a company's, or an inner (temporary) one. */
export const BILL_TYPES = ['person', 'company', 'inner'] as const;

export const BUYER_TYPES = ['customer', 'company', 'user'] as const;

/** Whether the sales API has an order or cash-up as the hub has it now. */
export const SYNC_STATES = ['local', 'pending', 'synced', 'refused'] as const;

/** An order taken on a till. Amounts are in the currency's minor units, as the sales API keeps them. */
export const orders = sqliteTable(
  'orders',
  {
    id: text().primaryKey(),
    posId: text()
      .notNull()
      .references(() => poses.id, { onDelete: 'cascade' }),
    /** `YYYYMMDD_0001`: the day and its count, as the old client numbered them. */
    number: text().notNull(),
    status: text({ enum: ORDER_STATUSES }).notNull().default('new'),
    type: text({ enum: ORDER_TYPES }).notNull().default('eat'),
    userId: text(),
    slotCode: text(),
    description: text(),
    isPre: integer({ mode: 'boolean' }).notNull().default(false),
    dueAt: integer({ mode: 'timestamp_ms' }),
    buyerType: text({ enum: BUYER_TYPES }),
    buyerId: text(),
    buyerName: text(),
    billType: text({ enum: BILL_TYPES }),
    registerNumber: text(),
    companyName: text(),
    totalAmount: integer().notNull().default(0),
    /** The cashier's discount on the whole order: a percent, or an amount when `directIsAmount`. */
    directDiscount: real().notNull().default(0),
    directIsAmount: integer({ mode: 'boolean' }).notNull().default(false),
    /**
     * The sales API couldn't price the sale when it was last saved (offline or failing): it is at
     * the config's prices, without pricing plans.
     */
    pricingSkipped: integer({ mode: 'boolean' }).notNull().default(false),
    cashAmount: integer().notNull().default(0),
    mobileAmount: integer().notNull().default(0),
    paidAmounts: text({ mode: 'json' }).$type<PaidAmount[]>().notNull().default([]),
    deliveryInfo: text({ mode: 'json' }).$type<DeliveryInfo>(),
    returnInfo: text({ mode: 'json' }).$type<ReturnInfo>(),
    couponCode: text(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
    paidAt: integer({ mode: 'timestamp_ms' }),
    /**
     * How eBarimt taxed it when it was paid: the POS's `receiptTax` then. Null: no eBarimt, or paid
     * before the hub took core's taxes.
     */
    taxInfo: text({ mode: 'json' }).$type<ReceiptTax['taxInfo']>(),
    /** The outbox: paid orders go to the sales API, and again whenever they change. */
    syncState: text({ enum: SYNC_STATES }).notNull().default('local'),
    syncError: text(),
    syncedAt: integer({ mode: 'timestamp_ms' }),
    /** The order's id in sales, once pushed. */
    salesId: text(),
  },
  (t) => [
    uniqueIndex('orders_pos_number_key').on(t.posId, t.number),
    index('orders_pos_created_idx').on(t.posId, t.createdAt),
    index('orders_sync_idx').on(t.syncState),
  ],
);

/** A line of an order. */
export const orderItems = sqliteTable(
  'order_items',
  {
    id: text().primaryKey(),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text().notNull(),
    name: text().notNull(),
    quantity: real().notNull(),
    unitPrice: integer().notNull(),
    /** The whole discount, and its percent of the line: what `discounts` add up to. */
    discountPercent: real().notNull().default(0),
    discount: integer().notNull().default(0),
    /**
     * What makes up the discount, in the order it comes off: pricing plans, a coupon, the cashier.
     * The till says from it why a line costs less, and the receipt names the plans.
     */
    discounts: text({ mode: 'json' }).$type<LineDiscount[]>().notNull().default([]),
    /** A line the hub adds: service charge or a category's add-on. */
    isPackage: integer({ mode: 'boolean' }).notNull().default(false),
    /** Free units a pricing plan gives: the hub adds them on each save; the cashier can't edit them. */
    isBonus: integer({ mode: 'boolean' }).notNull().default(false),
    isTake: integer({ mode: 'boolean' }).notNull().default(false),
    status: text({ enum: ITEM_STATUSES }).notNull().default('new'),
    description: text(),
    position: integer().notNull(),
    /** Its exception to its order's `taxInfo`, set when the order is paid; null: taxed as the order. */
    taxInfo: text({ mode: 'json' }).$type<ReceiptTax['products'][string]>(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId, t.position)],
);

/**
 * A cash-up is `new` until the cashier confirms it. `reconf`: the office deleted it in erxes and
 * sent it back, to be corrected and confirmed again.
 */
export const COVER_STATUSES = ['new', 'reconf', 'confirm'] as const;

/** A cash-up: what a cashier counted for a stretch of time, by payment type. */
export const covers = sqliteTable(
  'covers',
  {
    id: text().primaryKey(),
    posId: text()
      .notNull()
      .references(() => poses.id, { onDelete: 'cascade' }),
    userId: text().notNull(),
    /** Who saved or confirmed it last. */
    updatedBy: text(),
    status: text({ enum: COVER_STATUSES }).notNull().default('new'),
    beginAt: integer({ mode: 'timestamp_ms' }).notNull(),
    endAt: integer({ mode: 'timestamp_ms' }).notNull(),
    description: text(),
    details: text({ mode: 'json' }).$type<CoverDetail[]>().notNull().default([]),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
    syncState: text({ enum: SYNC_STATES }).notNull().default('local'),
    syncError: text(),
    /** When the hub's cleanup deleted orders it counted: its amounts can't be fetched again. */
    ordersDeletedAt: integer({ mode: 'timestamp_ms' }),
  },
  (t) => [index('covers_pos_end_idx').on(t.posId, t.endAt)],
);

/** Where a logged change was made: an order saved, the till's cart before saving, a cash-up. */
export const LOG_SOURCES = ['order', 'cart', 'cover'] as const;

export const LOG_ACTIONS = ['create', 'update', 'cancel', 'return', 'delete'] as const;

/** A change to an order, a cart or a cash-up, for admins to see who changed what and when. */
export const orderLogs = sqliteTable(
  'order_logs',
  {
    id: text().primaryKey(),
    posId: text()
      .notNull()
      .references(() => poses.id, { onDelete: 'cascade' }),
    source: text({ enum: LOG_SOURCES }).notNull(),
    action: text({ enum: LOG_ACTIONS }).notNull(),
    orderId: text(),
    orderNumber: text(),
    coverId: text(),
    /** The till's cart a cart change was made in: `order:<id>` once saved. */
    cartId: text(),
    userId: text().notNull(),
    changes: text({ mode: 'json' }).$type<LogChange[]>().notNull().default([]),
    occurredAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    index('order_logs_pos_time_idx').on(t.posId, t.occurredAt),
    index('order_logs_order_idx').on(t.orderId),
  ],
);

export const RECEIPT_KINDS = ['put', 'return'] as const;

/** `unsent`: built but kept off PosAPI, its lines taxed NOT_SEND: the buyer gets an inner one. */
export const RECEIPT_STATUSES = ['pending', 'success', 'failed', 'unsent'] as const;

/**
 * An eBarimt receipt the hub issued at the shop's PosAPI for a paid order, or its return.
 * Amounts are in minor units. Pushed with its order; a failed one waits for the cashier to send it
 * again from history.
 */
export const receipts = sqliteTable(
  'receipts',
  {
    id: text().primaryKey(),
    posId: text()
      .notNull()
      .references(() => poses.id, { onDelete: 'cascade' }),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    kind: text({ enum: RECEIPT_KINDS }).notNull(),
    status: text({ enum: RECEIPT_STATUSES }).notNull().default('pending'),
    /** Core's eBarimt config whose PosAPI it went to; its return goes the same way. */
    ebarimtId: text(),
    /** A return: the receipt it gives back. */
    returnOfId: text(),
    type: text({ enum: ['B2C_RECEIPT', 'B2B_RECEIPT'] }),
    /** The company's registration number the cashier gave, looked up for its tax number. */
    registerNumber: text(),
    customerTin: text(),
    customerName: text(),
    /** The buyer's eBarimt consumer number, 8 digits. */
    consumerNo: text(),
    totalAmount: integer().notNull().default(0),
    totalVat: integer().notNull().default(0),
    totalCityTax: integer().notNull().default(0),
    /** PosAPI's id and date, which a return needs. */
    billId: text(),
    billDate: text(),
    lottery: text(),
    qrData: text(),
    error: text(),
    request: text({ mode: 'json' }).$type<Record<string, unknown>>(),
    response: text({ mode: 'json' }).$type<unknown>(),
    /** When a send last took it; a pending one taken two minutes ago was interrupted. */
    sentAt: integer({ mode: 'timestamp_ms' }),
    /** Returned, or never issued before its order was: no longer counts. */
    inactiveAt: integer({ mode: 'timestamp_ms' }),
    createdBy: text(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('receipts_order_idx').on(t.orderId, t.createdAt)],
);

/** Core's invoice statuses. */
export const INVOICE_STATUSES = [
  'pending',
  'paid',
  'cancelled',
  'expired',
  'failed',
  'refunded',
] as const;

/**
 * An online payment for an unpaid order: core's invoice through one of the POS's gateways. Once
 * paid, its amount is a payment on the order (`paidAmounts`, the gateway's key as its type).
 */
export const invoices = sqliteTable(
  'invoices',
  {
    /** Core's id. */
    id: text().primaryKey(),
    posId: text()
      .notNull()
      .references(() => poses.id, { onDelete: 'cascade' }),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    gatewayId: text().notNull(),
    amount: integer().notNull(),
    status: text({ enum: INVOICE_STATUSES }).notNull().default('pending'),
    /** The QR and links the payer opens. */
    payment: text({ mode: 'json' }).$type<TillInvoice['payment']>().notNull(),
    createdBy: text().notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('invoices_order_idx').on(t.orderId)],
);
