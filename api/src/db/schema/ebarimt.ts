import { sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  foreignKey,
  index,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { Id } from '#/modules/shared.ts';
import { createdAt, emptyTextArray, id, money, orgId, sortOrder, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { stages } from './pipelines.ts';

// eBarimt, Mongolia's tax receipt system. Receipts go to the merchant's PosAPI
// (a service the tax office gives each merchant), which reports them to the tax office.

/** How PosAPI taxes a line: with VAT, VAT-free, 0% VAT, or kept off the tax receipt. */
export const TAX_TYPES = ['VAT_ABLE', 'VAT_FREE', 'VAT_ZERO', 'NOT_SEND'] as const;
export const PAYMENT_CODES = ['CASH', 'PAYMENT_CARD'] as const;
export const RULE_KINDS = ['vat', 'ctax'] as const;
export const STAGE_CONFIG_KINDS = ['put', 'return'] as const;
export const CONTENT_TYPES = ['deal', 'pos_order'] as const;
export const RECEIPT_KINDS = ['put', 'return'] as const;

/** Who sent it to PosAPI: sales, or a POS hub at the till, which pushes it with its order. */
export const RECEIPT_ISSUERS = ['sales', 'till'] as const;

/** `unsent`: built but kept off PosAPI (skip mode, or lines taxed NOT_SEND). */
export const RECEIPT_STATUSES = ['pending', 'success', 'failed', 'unsent'] as const;

const PropertyKey = z.string().trim().min(1).max(100);

/** Who the receipt is for, read from the deal. */
export const BuyerRules = z.object({
  /** A deal property saying person or company (`B2B`, `Company`, `Байгууллага`, `3`, …). */
  billTypeField: PropertyKey.optional(),
  /** A deal property with the company's registration or tax number. */
  regNoField: PropertyKey.optional(),
  /** Use the deal's company's code as its registration number. */
  useDealCompany: z.boolean().optional(),
});

/** The receipt settings a stage may change. */
const Overridable = {
  /** Build receipts without sending them to PosAPI. */
  skip: z.boolean(),
  /** Issued receipts' events ask automations to email the buyer. */
  sendEmail: z.boolean(),
  buyer: BuyerRules,
};

/** What a stage may change in the organisation's settings and its pipeline's eBarimt config. */
export const ReceiptOverrides = z
  .object(Overridable)
  .partial()
  .extend({
    /** Core's eBarimt config for this stage's receipts; none: the pipeline's. */
    ebarimtId: Id.nullish(),
    /** PosAPI payment code by the pipeline's payment type; unlisted: card types pay by card. */
    paymentCodes: z.record(z.string().max(50), z.enum(PAYMENT_CODES)).optional(),
    /** Payment types an earlier receipt already covered (a prepayment): their share is left off. */
    preTaxPaymentTypes: z.array(z.string().max(50)).max(50).optional(),
  });

export type ReceiptOverrides = z.infer<typeof ReceiptOverrides>;

/**
 * How sales builds its receipts; none saved: the defaults. Where they go (PosAPI, the merchant,
 * its VAT) is core's eBarimt config, picked by each POS and pipeline (`ebarimtId`).
 */
export const ebarimtSettings = table('ebarimt_settings', {
  orgId: text().primaryKey(),
  /** The tax office's taxpayer lookup. */
  checkTaxpayerUrl: text().notNull(),
  skip: boolean().notNull().default(false),
  sendEmail: boolean().notNull().default(false),
  buyer: jsonb().$type<z.infer<typeof BuyerRules>>().notNull().default({}),
  /** Retired: core's eBarimt config's status turns its receipts off. */
  enabled: boolean().notNull().default(true),
  /** Retired: core's eBarimt config holds the merchant. */
  companyName: text(),
  /** Retired: core's eBarimt config holds the PosAPI address. */
  posApiUrl: text(),
  /** Retired: never sent on a receipt. */
  companyRd: text().notNull().default(''),
  /** Retired: core's eBarimt config holds the merchant. */
  merchantTin: text(),
  /** Retired: core's eBarimt config holds the merchant. */
  districtCode: text(),
  /** Retired: core's eBarimt config holds the merchant. */
  posNo: text().notNull().default(''),
  /** Retired: core's eBarimt config holds the merchant. */
  branchNo: text().notNull().default(''),
  /** Retired: core's eBarimt config's `vatPercent` (0: no VAT). */
  hasVat: boolean().notNull().default(true),
  /** Retired: core's eBarimt config's `vatPercent`. */
  vatPercent: doublePrecision().notNull().default(10),
  /** Retired: core's eBarimt config's `cityTaxPercent` (0: none). */
  hasCityTax: boolean().notNull().default(false),
  /** Retired: core's eBarimt config's `cityTaxPercent`. */
  cityTaxPercent: doublePrecision().notNull().default(0),
  /** Retired: core's eBarimt config's `classificationCode`. */
  classificationCode: text(),
  updatedBy: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A deal stage that issues receipts (`put`) or returns them (`return`). */
export const ebarimtStageConfigs = table(
  'ebarimt_stage_configs',
  {
    id: id(),
    orgId: orgId(),
    stageId: text().notNull(),
    kind: text({ enum: STAGE_CONFIG_KINDS }).notNull(),
    title: text().notNull(),
    overrides: jsonb().$type<ReceiptOverrides>().notNull().default({}),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_ebarimt_stage_configs_org_stage_key').on(t.orgId, t.stageId),
    foreignKey({
      columns: [t.orgId, t.stageId],
      foreignColumns: [stages.orgId, stages.id],
      name: 'sales_ebarimt_stage_configs_stage_fk',
    }).onDelete('cascade'),
  ],
);

/**
 * Retired: core's eBarimt product rules (Settings › Integrations › eBarimt) tax sales' receipts
 * through `ebarimt.taxInfo`. Kept unread, with the rules members made here before.
 */
export const ebarimtProductRules = table(
  'ebarimt_product_rules',
  {
    id: id(),
    orgId: orgId(),
    title: text().notNull(),
    kind: text({ enum: RULE_KINDS }).notNull(),
    productIds: text().array().notNull().default(emptyTextArray),
    categoryIds: text().array().notNull().default(emptyTextArray),
    excludeProductIds: text().array().notNull().default(emptyTextArray),
    excludeCategoryIds: text().array().notNull().default(emptyTextArray),
    /** Stages it applies in; empty: every stage. */
    stageIds: text().array().notNull().default(emptyTextArray),
    /** `vat` rules: the tax type and its code (301, 501, …). */
    taxType: text({ enum: TAX_TYPES }),
    taxCode: text(),
    /** `ctax` rules: the city tax percent. */
    taxPercent: doublePrecision(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('sales_ebarimt_product_rules_org_kind_idx').on(t.orgId, t.kind)],
);

/**
 * Retired: core's eBarimt product groups put a main and a sub product on one receipt line, for
 * sales' receipts too (`ebarimt.productGroups`). Kept unread, with the groups made here before.
 */
export const ebarimtProductGroups = table(
  'ebarimt_product_groups',
  {
    id: id(),
    orgId: orgId(),
    mainProductId: text().notNull(),
    subProductId: text().notNull(),
    order: sortOrder(),
    active: boolean().notNull().default(true),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('sales_ebarimt_product_groups_org_main_key').on(t.orgId, t.mainProductId)],
);

/**
 * A receipt sent to PosAPI, or its return. Amounts are in the smallest unit. The sale's own
 * transaction makes it pending (`modules/ebarimt/queue.ts`), so it outlives a crash; `key` makes
 * one sale event issue once: a deal entering a stage, a POS order paid.
 */
export const ebarimtReceipts = table(
  'ebarimt_receipts',
  {
    id: id(),
    orgId: orgId(),
    key: text().notNull(),
    kind: text({ enum: RECEIPT_KINDS }).notNull(),
    contentType: text({ enum: CONTENT_TYPES }).notNull(),
    contentId: text().notNull(),
    /** The deal's stage that issued it. */
    stageId: text(),
    /** Core's eBarimt config it went to PosAPI with; its return goes the same way. */
    ebarimtId: text(),
    /** A till's receipt went to the shop's PosAPI: only that till sends it again or returns it. */
    issuer: text({ enum: RECEIPT_ISSUERS }).notNull().default('sales'),
    number: text(),
    status: text({ enum: RECEIPT_STATUSES }).notNull().default('pending'),
    type: text({ enum: ['B2C_RECEIPT', 'B2B_RECEIPT'] }),
    customerTin: text(),
    customerName: text(),
    consumerNo: text(),
    totalAmount: money().notNull().default(0),
    totalVat: money().notNull().default(0),
    totalCityTax: money().notNull().default(0),
    /** PosAPI's id and date, which a return needs. */
    billId: text(),
    billDate: text(),
    lottery: text(),
    qrData: text(),
    error: text(),
    request: jsonb(),
    response: jsonb(),
    /** A return: the receipt it returns. */
    returnOfId: text(),
    /** A put that replaced an earlier receipt of the same sale. */
    replacesId: text(),
    /** Its id in core's register once `recordReceipt` took it; null: not in core yet. */
    coreReceiptId: text(),
    /** Returned or replaced: no longer counts. */
    inactiveAt: timestamp({ withTimezone: true }),
    /** When a send last took it; a pending one taken over two minutes ago was interrupted. */
    sentAt: timestamp({ withTimezone: true }),
    createdBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_ebarimt_receipts_org_id_key').on(t.orgId, t.id),
    uniqueIndex('sales_ebarimt_receipts_org_key_key').on(t.orgId, t.key),
    index('sales_ebarimt_receipts_org_content_idx').on(t.orgId, t.contentType, t.contentId),
    index('sales_ebarimt_receipts_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id),
    index('sales_ebarimt_receipts_org_bill_idx')
      .on(t.orgId, t.billId)
      .where(sql`${t.billId} is not null`),
    foreignKey({
      columns: [t.orgId, t.returnOfId],
      foreignColumns: [t.orgId, t.id],
      name: 'sales_ebarimt_receipts_return_of_fk',
    }),
    foreignKey({
      columns: [t.orgId, t.replacesId],
      foreignColumns: [t.orgId, t.id],
      name: 'sales_ebarimt_receipts_replaces_fk',
    }),
  ],
);
