import {
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { Id } from '#/modules/shared.ts';
import { createdAt, emptyTextArray, id, money, orgId, quantity, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import type { TierBand } from './scores.ts';
import type { KitchenScreen, PermissionConfig, UiOptions, WaitingScreen } from './posSettings.ts';
import type { PaymentType } from './pipelines.ts';

// Point of sale. A POS is a till (or a kiosk, a waiter's tablet) running the
// POS client app; it pulls its settings and catalog and pushes its orders and
// cash-up reports with its token (modules/pos/client). Its branch and department
// are core's, by id in sales' copy (`sales_teams`).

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

/** Who bought: a core customer or company, or a team member (staff sales). */
export const BUYER_TYPES = ['customer', 'company', 'user'] as const;

/** A product the POS adds for a category, such as a packaging fee. */
export const CategoryProduct = z.object({
  categoryId: Id,
  productId: Id,
  code: z.string().max(100).optional(),
  name: z.string().max(200).optional(),
});

/** Money in the smallest unit. */
export const Amount = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

/** A payment the POS took besides cash and the card terminal. */
export const PaidAmount = z.object({
  type: z.string().trim().min(1).max(50),
  amount: Amount,
  info: z.record(z.string(), z.unknown()).optional(),
});

export const ReturnInfo = z.object({
  cashAmount: Amount.default(0),
  paidAmounts: z.array(PaidAmount).max(30).default([]),
  returnedAt: z.iso.datetime(),
  returnedBy: Id.optional(),
  description: z.string().trim().max(2000).optional(),
});

/** One payment kind's part of a cash-up. */
export const CoverDetail = z.object({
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

type Settings = Record<string, unknown>;

/** The tier whose band holds a paid order's total, set in the wallet; `onlyUpgrade` never lowers it. */
export interface PosEarnTier {
  walletId: string;
  bands: TierBand[];
  onlyUpgrade: boolean;
}

/** A receipt for a person, or for a company by its registration number. */
export type BillTo = { type: 'person' } | { type: 'company'; regNo: string };

export const pos = table(
  'pos',
  {
    id: id(),
    orgId: orgId(),
    name: text().notNull(),
    description: text(),
    /** Online: a web shop or QR menu rather than a till. */
    isOnline: boolean().notNull().default(false),
    /** Cashiers type it to open protected actions on the till. */
    orderPassword: text(),
    /** The web address an online POS serves. */
    pdomain: text(),
    /** Core team members who manage or work the till. */
    adminIds: text().array().notNull().default(emptyTextArray),
    cashierIds: text().array().notNull().default(emptyTextArray),
    /** The `sales_teams` the till sells for; its orders carry them. */
    branchId: text(),
    departmentId: text(),
    /** Other branches whose stock the till may sell. */
    allowBranchIds: text().array().notNull().default(emptyTextArray),
    /** Product fields the till shows. */
    productDetails: text().array().notNull().default(emptyTextArray),
    paymentTypes: jsonb().$type<PaymentType[]>().notNull().default([]),
    /** A service charge (percent) added to orders, booked on this core product. */
    serviceChargePercent: doublePrecision().notNull().default(0),
    serviceChargeProductId: text(),
    /** The first order number of a day, and how many numbers it may skip. */
    beginNumber: text(),
    maxSkipNumber: integer(),
    allowTypes: text({ enum: ORDER_TYPES }).array().notNull().default(emptyTextArray),
    categoryProducts: jsonb().$type<z.infer<typeof CategoryProduct>[]>().notNull().default([]),
    initialCategoryIds: text().array().notNull().default(emptyTextArray),
    kioskExcludeCategoryIds: text().array().notNull().default(emptyTextArray),
    kioskExcludeProductIds: text().array().notNull().default(emptyTextArray),
    /** Stock: show it, check it before selling (except these categories), keep it. */
    showRemainder: boolean().notNull().default(false),
    checkRemainder: boolean().notNull().default(false),
    checkExcludeCategoryIds: text().array().notNull().default(emptyTextArray),
    saveRemainder: boolean().notNull().default(false),
    /** Whole quantities only. */
    banFractions: boolean().notNull().default(false),
    /** Paid orders get an eBarimt receipt (with eBarimt on in the settings). */
    issueEbarimt: boolean().notNull().default(false),
    /** The till takes loyalty coupons; off by default, so a POS without them never asks for one. */
    acceptCoupons: boolean().notNull().default(false),
    /** The till takes the buyer's loyalty vouchers; off by default, like coupons. */
    acceptVouchers: boolean().notNull().default(false),
    /** The score campaign a paid order earns from; none: orders earn nothing here. */
    earnCampaignId: text(),
    /** The tier a paid order's amount sets in a wallet; none: orders leave tiers alone. */
    earnTier: jsonb().$type<PosEarnTier>(),
    /** Settings only the POS client reads, kept as it sends them. */
    waitingScreen: jsonb().$type<WaitingScreen>().notNull().default({}),
    kioskMachine: jsonb().$type<Settings>().notNull().default({}),
    kitchenScreen: jsonb().$type<KitchenScreen>().notNull().default({}),
    uiOptions: jsonb().$type<UiOptions>().notNull().default({}),
    deliveryConfig: jsonb().$type<Settings>().notNull().default({}),
    cardsConfig: jsonb().$type<Settings>().notNull().default({}),
    permissionConfig: jsonb().$type<PermissionConfig>().notNull().default({}),
    customerCreateConfig: jsonb().$type<Settings>().notNull().default({}),
    /** When the POS client last pulled its settings. */
    lastSyncedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_org_id_key').on(t.orgId, t.id),
    index('sales_pos_org_name_idx').on(t.orgId, t.name),
  ],
);

/**
 * Which POS a client token opens. No org_id and no row-level security: the
 * POS client's request names no organisation, so this is how it finds one.
 * Only the token's SHA-256 is kept.
 */
export const posTokens = table(
  'pos_tokens',
  {
    tokenHash: text().primaryKey(),
    posOrgId: text().notNull(),
    posId: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_tokens_pos_key').on(t.posOrgId, t.posId),
    foreignKey({
      columns: [t.posOrgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_tokens_pos_fk',
    }).onDelete('cascade'),
  ],
);

/**
 * A team member's password for signing in at a till, set in the POS settings. The till checks it
 * itself, offline too, so it gets the hash with its config; core's own password never leaves core.
 */
export const posPasswords = table(
  'pos_passwords',
  {
    id: id(),
    orgId: orgId(),
    userId: text().notNull(),
    /** `scrypt$<salt>$<key>`, both base64url (modules/pos/passwords.ts). */
    passwordHash: text().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('sales_pos_passwords_org_user_key').on(t.orgId, t.userId)],
);

/** A menu section on the till: core products picked by category and id. */
export const productGroups = table(
  'product_groups',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    name: text().notNull(),
    description: text(),
    /** Categories include their subcategories. */
    categoryIds: text().array().notNull().default(emptyTextArray),
    excludedCategoryIds: text().array().notNull().default(emptyTextArray),
    productIds: text().array().notNull().default(emptyTextArray),
    excludedProductIds: text().array().notNull().default(emptyTextArray),
    order: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('sales_product_groups_org_pos_idx').on(t.orgId, t.posId, t.order),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_product_groups_pos_fk',
    }).onDelete('cascade'),
  ],
);

/** A table or seat orders are taken for. */
export const posSlots = table(
  'pos_slots',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    code: text().notNull(),
    name: text(),
    /** Its place and shape on the floor plan. */
    option: jsonb().$type<Settings>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_slots_org_code_key').on(t.orgId, t.posId, t.code),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_slots_pos_fk',
    }).onDelete('cascade'),
  ],
);

export const POS_ORDER_CLIENT_INDEX = 'sales_pos_orders_org_client_key';

/** An order a POS took. Amounts are in `currency`'s smallest unit. */
export const posOrders = table(
  'pos_orders',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    /** The POS client's own id: pushing the order again updates it. */
    clientId: text().notNull(),
    number: text().notNull(),
    status: text({ enum: ORDER_STATUSES }).notNull().default('new'),
    type: text({ enum: ORDER_TYPES }).notNull().default('take'),
    /** Where it came from on the POS side (kiosk, QR menu, …). */
    origin: text(),
    description: text(),
    /** The cashier: a core team member. */
    userId: text(),
    /** The POS's branch and department when the order came in. */
    branchId: text(),
    departmentId: text(),
    buyerType: text({ enum: BUYER_TYPES }),
    /** Core's customer or company, or a team member's user id. */
    buyerId: text(),
    slotCode: text(),
    isPre: boolean().notNull().default(false),
    /** Sum of the lines' amounts. */
    totalAmount: money().notNull().default(0),
    cashAmount: money().notNull().default(0),
    /** Paid online or by card terminal. */
    mobileAmount: money().notNull().default(0),
    paidAmounts: jsonb().$type<z.infer<typeof PaidAmount>[]>().notNull().default([]),
    currency: text().notNull(),
    paidAt: timestamp({ withTimezone: true }),
    dueAt: timestamp({ withTimezone: true }),
    returnInfo: jsonb().$type<z.infer<typeof ReturnInfo>>(),
    deliveryInfo: jsonb().$type<Settings>(),
    /** Who the buyer asked the eBarimt receipt for; none: decided from the buyer. */
    billTo: jsonb().$type<BillTo>(),
    /** The deal made from it, if any. */
    dealId: text(),
    /** When the POS took it. */
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_orders_org_id_key').on(t.orgId, t.id),
    uniqueIndex(POS_ORDER_CLIENT_INDEX).on(t.orgId, t.posId, t.clientId),
    index('sales_pos_orders_org_pos_created_idx').on(t.orgId, t.posId, t.createdAt),
    index('sales_pos_orders_org_created_idx').on(t.orgId, t.createdAt),
    index('sales_pos_orders_org_paid_idx').on(t.orgId, t.paidAt),
    index('sales_pos_orders_org_buyer_idx').on(t.orgId, t.buyerId),
    index('sales_pos_orders_org_number_idx').on(t.orgId, t.number),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_orders_pos_fk',
    }),
  ],
);

/** A product on an order. */
export const posOrderLines = table(
  'pos_order_lines',
  {
    id: id(),
    orgId: orgId(),
    orderId: text().notNull(),
    /** Core's product, and its name when sold. */
    productId: text().notNull(),
    name: text().notNull(),
    quantity: quantity().notNull(),
    unitPrice: money().notNull(),
    discountPercent: doublePrecision().notNull().default(0),
    discount: money().notNull().default(0),
    /** quantity × unitPrice − discount. */
    amount: money().notNull(),
    isPackage: boolean().notNull().default(false),
    /** Taken away from an eat-in order. */
    isTake: boolean().notNull().default(false),
    description: text(),
    order: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('sales_pos_order_lines_org_order_idx').on(t.orgId, t.orderId, t.order),
    index('sales_pos_order_lines_org_product_idx').on(t.orgId, t.productId),
    foreignKey({
      columns: [t.orgId, t.orderId],
      foreignColumns: [posOrders.orgId, posOrders.id],
      name: 'sales_pos_order_lines_order_fk',
    }).onDelete('cascade'),
  ],
);

export const COVER_STATUSES = ['new', 'confirm'] as const;

/** A cashier's cash-up: what the till took per payment kind over a shift. */
export const posCovers = table(
  'pos_covers',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    clientId: text().notNull(),
    status: text({ enum: COVER_STATUSES }).notNull().default('new'),
    beginAt: timestamp({ withTimezone: true }),
    endAt: timestamp({ withTimezone: true }),
    description: text(),
    /** The cashier: a core team member. */
    userId: text(),
    details: jsonb().$type<z.infer<typeof CoverDetail>[]>().notNull().default([]),
    /** A note from the office, which the POS client never changes. */
    note: text(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pos_covers_org_client_key').on(t.orgId, t.posId, t.clientId),
    index('sales_pos_covers_org_end_idx').on(t.orgId, t.endAt),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_covers_pos_fk',
    }).onDelete('cascade'),
  ],
);
