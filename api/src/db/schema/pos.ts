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
import {
  createdAt,
  emptyTextArray,
  id,
  lineTaxInfo,
  money,
  orgId,
  paymentChoice,
  quantity,
  saleTaxInfo,
  updatedAt,
} from '../columns.ts';
import { table } from '../table.ts';
import type {
  CardsConfig,
  DeliveryConfig,
  KitchenScreen,
  PermissionConfig,
  UiOptions,
  WaitingScreen,
} from './posSettings.ts';
import type { PaymentType } from './pipelines.ts';
import type { DeliveryInfo, PaidAmount, ReturnInfo } from './posPayments.ts';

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

type Settings = Record<string, unknown>;

/** The tier whose band holds a paid order's total, set in the programme; `onlyUpgrade` never lowers it. */
export const PosEarnTier = z.object({
  programId: Id,
  bands: z
    .array(
      z.object({
        tier: z.string().min(1).max(64),
        min: z.number().min(0).nullish(),
        max: z.number().min(0).nullish(),
      }),
    )
    .min(1)
    .max(50),
  onlyUpgrade: z.boolean().default(false),
});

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
    /**
     * Stock, in core at the POS's branch and department unless its Erkhet settings name a stock
     * account and location: show it on the till, refuse to sell more than it (except these
     * categories), and take every closed order's goods out of core's stock.
     */
    showRemainder: boolean().notNull().default(false),
    checkRemainder: boolean().notNull().default(false),
    checkExcludeCategoryIds: text().array().notNull().default(emptyTextArray),
    saveRemainder: boolean().notNull().default(false),
    /** Whole quantities only. */
    banFractions: boolean().notNull().default(false),
    /** Paid orders get an eBarimt receipt, from `ebarimtId`'s config. */
    issueEbarimt: boolean().notNull().default(false),
    /** The till takes loyalty coupons; off by default, so a POS without them never asks for one. */
    acceptCoupons: boolean().notNull().default(false),
    /** The till takes the buyer's loyalty vouchers; off by default, like coupons. */
    acceptVouchers: boolean().notNull().default(false),
    /** The score campaign a paid order earns from; none: orders earn nothing here. */
    earnCampaignId: text(),
    /** The tier a paid order's amount sets in a programme; none: orders leave tiers alone. */
    earnTier: jsonb().$type<z.infer<typeof PosEarnTier>>(),
    /** Settings only the POS client reads, kept as it sends them. */
    waitingScreen: jsonb().$type<WaitingScreen>().notNull().default({}),
    kioskMachine: jsonb().$type<Settings>().notNull().default({}),
    kitchenScreen: jsonb().$type<KitchenScreen>().notNull().default({}),
    uiOptions: jsonb().$type<UiOptions>().notNull().default({}),
    deliveryConfig: jsonb().$type<DeliveryConfig>().notNull().default({}),
    cardsConfig: jsonb().$type<CardsConfig>().notNull().default({}),
    permissionConfig: jsonb().$type<PermissionConfig>().notNull().default({}),
    customerCreateConfig: jsonb().$type<Settings>().notNull().default({}),
    /** The gateways the till offers and the eBarimt config its receipts come from. */
    ...paymentChoice(),
    /** When the POS client last pulled its settings. */
    lastSyncedAt: timestamp({ withTimezone: true }),
    /**
     * Counts the changes to what its till pulls: its settings, menu, tables and till passwords,
     * and the organisation's products and pricing plans (`modules/pos/client/revision.ts`). Its
     * hub pulls the config again when this moves.
     */
    configRevision: integer().notNull().default(0),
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
    paidAmounts: jsonb().$type<PaidAmount[]>().notNull().default([]),
    currency: text().notNull(),
    paidAt: timestamp({ withTimezone: true }),
    dueAt: timestamp({ withTimezone: true }),
    returnInfo: jsonb().$type<z.infer<typeof ReturnInfo>>(),
    deliveryInfo: jsonb().$type<DeliveryInfo>(),
    /** Who the buyer asked the eBarimt receipt for; none: decided from the buyer. */
    billTo: jsonb().$type<BillTo>(),
    /** The deal the paid order became (the POS's `cardsConfig`), if any. */
    dealId: text(),
    /** The deal its delivery became once done (the POS's `deliveryConfig`), if any. */
    deliveryDealId: text(),
    /** What accounting answered when it last posted the order: `success` or why it could not. */
    accountingResponse: text(),
    /** How the till taxed it when it was paid, from core's eBarimt; its lines keep their exceptions. */
    taxInfo: saleTaxInfo(),
    /**
     * When its goods first went to core's stock (`modules/pos/stock.ts`): paid on a POS that keeps
     * stock, or taken by its till before it was paid. From then on core has it as a document.
     */
    stockMovedAt: timestamp({ withTimezone: true }),
    /**
     * The place its goods moved at, its POS's branch and department pair then (both null: the
     * empty place). Its document is sent there every time, even after the POS moves.
     */
    stockBranchId: text(),
    stockDepartmentId: text(),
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
    taxInfo: lineTaxInfo(),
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
