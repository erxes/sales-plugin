import {
  boolean,
  foreignKey,
  index,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { Id } from '#/modules/shared.ts';
import { createdAt, emptyTextArray, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { stages } from './pipelines.ts';
import { pos } from './pos.ts';

// Erkhet, the Mongolian accounting system. Sales sends it sales, returns and
// stock moves, and asks it what was synced and what is in stock.

/** On entering the stage: record a sale, return the deal's sale, or move stock. */
export const ERKHET_STAGE_KINDS = ['sale', 'return', 'move'] as const;

/** A return: annul the sale (`note`), or post a sales return, with its payments too (`full`). */
export const ERKHET_RETURN_KINDS = ['note', 'sale', 'full'] as const;

/** Which date the document gets; the `first…` ones keep the date of the first sync. */
export const ERKHET_DATE_KINDS = [
  'now',
  'lastMove',
  'created',
  'closeOrCreated',
  'closeOrMove',
  'firstOrMove',
  'firstOrCreated',
] as const;

/** Erkhet's payment fields. */
export const ERKHET_PAY_FIELDS = [
  'cashAmount',
  'cardAmount',
  'card2Amount',
  'mobileAmount',
  'debtAmount',
  'debtBarterAmount',
  'preAmount',
  'insuranceAmount',
] as const;

export const ERKHET_CONTENT_TYPES = [
  'deal',
  'pos_order',
  'product',
  'customer',
  'company',
] as const;

export const ERKHET_SYNC_STATUSES = ['pending', 'success', 'failed'] as const;

type PayField = (typeof ERKHET_PAY_FIELDS)[number];

/** One of Erkhet's codes: an account, location or category. */
export const Code = z.string().trim().max(100);

/** Erkhet's account and location for the lines placed in a branch and department. */
export const MoveRule = z.object({
  branchId: Id.nullable(),
  departmentId: Id.nullable(),
  account: Code,
  location: Code,
  moveAccount: Code,
  moveLocation: Code,
});

/** The organisation's Erkhet connection; none: Erkhet is off. */
export const erkhetSettings = table('erkhet_settings', {
  orgId: text().primaryKey(),
  enabled: boolean().notNull().default(true),
  /** Erkhet's address, for example `https://erkhet.biz`. */
  url: text().notNull(),
  apiKey: text().notNull(),
  apiSecret: text().notNull(),
  apiToken: text().notNull(),
  /** The Erkhet user documents are recorded as. */
  userEmail: text().notNull(),
  /** Where the part of a sale nobody paid yet goes. */
  defaultPay: text({ enum: ERKHET_PAY_FIELDS }).notNull().default('debtAmount'),
  hasVat: boolean().notNull().default(false),
  hasCityTax: boolean().notNull().default(false),
  /** Accounts and category for products sent to Erkhet. */
  costAccount: text().notNull().default(''),
  saleAccount: text().notNull().default(''),
  productCategoryCode: text().notNull().default(''),
  /** The customer code a stock move without one uses. */
  defaultCustomer: text().notNull().default(''),
  /** Erkhet's categories for the customers and companies sent to it, and the name of a nameless one. */
  customerCategoryCode: text().notNull().default(''),
  companyCategoryCode: text().notNull().default(''),
  customerDefaultName: text().notNull().default(''),
  updatedBy: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A deal stage that sends the deal to Erkhet. */
export const erkhetStageConfigs = table(
  'erkhet_stage_configs',
  {
    id: id(),
    orgId: orgId(),
    stageId: text().notNull(),
    kind: text({ enum: ERKHET_STAGE_KINDS }).notNull(),
    title: text().notNull(),
    /** Null: the settings' user. */
    userEmail: text(),
    defaultPay: text({ enum: ERKHET_PAY_FIELDS }),
    /** Erkhet's payment field by the pipeline's payment type. */
    payFields: jsonb().$type<Record<string, PayField>>().notNull().default({}),
    dateKind: text({ enum: ERKHET_DATE_KINDS }).notNull().default('now'),
    returnKind: text({ enum: ERKHET_RETURN_KINDS }).notNull().default('note'),
    /** Null: the settings' choice. */
    hasVat: boolean(),
    hasCityTax: boolean(),
    /** Retired: each line's tax comes from the deal's eBarimt `taxInfo`. */
    ruleIds: text().array().notNull().default(emptyTextArray),
    moveRules: jsonb().$type<z.infer<typeof MoveRule>[]>().notNull().default([]),
    /** A deal property that gets Erkhet's answer when it refuses. */
    responseField: text(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_erkhet_stage_configs_org_stage_key').on(t.orgId, t.stageId),
    foreignKey({
      columns: [t.orgId, t.stageId],
      foreignColumns: [stages.orgId, stages.id],
      name: 'sales_erkhet_stage_configs_stage_fk',
    }).onDelete('cascade'),
  ],
);

/** A POS whose paid and returned orders go to Erkhet. */
export const erkhetPosConfigs = table(
  'erkhet_pos_configs',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    enabled: boolean().notNull().default(true),
    userEmail: text(),
    defaultPay: text({ enum: ERKHET_PAY_FIELDS }),
    payFields: jsonb().$type<Record<string, PayField>>().notNull().default({}),
    /** Erkhet's account and location the POS sells from, for its stock. */
    account: text().notNull().default(''),
    location: text().notNull().default(''),
    hasVat: boolean(),
    hasCityTax: boolean(),
    /** Retired: each line's tax comes from the order's eBarimt `taxInfo`. */
    ruleIds: text().array().notNull().default(emptyTextArray),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_erkhet_pos_configs_org_pos_key').on(t.orgId, t.posId),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_erkhet_pos_configs_pos_fk',
    }).onDelete('cascade'),
  ],
);

/**
 * One document sent to Erkhet, with what went and what came back. `key` makes
 * one event send once: a deal entering a stage, a POS order paid.
 */
export const erkhetSyncLogs = table(
  'erkhet_sync_logs',
  {
    id: id(),
    orgId: orgId(),
    key: text().notNull(),
    contentType: text({ enum: ERKHET_CONTENT_TYPES }).notNull(),
    contentId: text().notNull(),
    /** Erkhet's action, such as `get-response-send-order-info`. */
    action: text().notNull(),
    status: text({ enum: ERKHET_SYNC_STATUSES }).notNull().default('pending'),
    /** The deal's stage that sent it. */
    stageId: text(),
    request: jsonb(),
    response: jsonb(),
    error: text(),
    sentAt: timestamp({ withTimezone: true }),
    createdBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_erkhet_sync_logs_org_key_key').on(t.orgId, t.key),
    index('sales_erkhet_sync_logs_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id),
    index('sales_erkhet_sync_logs_org_content_idx').on(t.orgId, t.contentType, t.contentId),
  ],
);
