import { sql } from 'drizzle-orm';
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
import {
  createdAt,
  emptyTextArray,
  id,
  money,
  orgId,
  quantity,
  sortOrder,
  updatedAt,
} from '../columns.ts';
import { table } from '../table.ts';
import { stages } from './pipelines.ts';

export const PRIORITIES = ['critical', 'high', 'normal', 'low'] as const;
export const BROKER_TYPES = ['customer', 'company', 'user'] as const;
export const TIME_TRACK_STATUSES = ['started', 'paused', 'stopped', 'completed'] as const;

export interface TimeTrack {
  status: (typeof TIME_TRACK_STATUSES)[number];
  /** Seconds spent before the current run. */
  spentSeconds: number;
  /** When the current run started; null while not running. */
  startedAt: string | null;
}

/** Another deal it depends on in the timeline view. */
export interface DealRelation {
  dealId: string;
  start?: string;
  end?: string;
}

export const DEAL_NUMBER_INDEX = 'sales_deals_org_number_key';

export const deals = table(
  'deals',
  {
    id: id(),
    orgId: orgId(),
    stageId: text().notNull(),
    /** The stage it was created in, for conversion reports. */
    initialStageId: text().notNull(),
    parentId: text(),
    number: text(),
    name: text().notNull(),
    description: text().notNull().default(''),
    order: sortOrder(),
    priority: text({ enum: PRIORITIES }),
    startDate: timestamp({ withTimezone: true }),
    closeDate: timestamp({ withTimezone: true }),
    stageChangedAt: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    reminderMinutes: integer(),
    isComplete: boolean().notNull().default(false),
    assignedUserIds: text().array().notNull().default(emptyTextArray),
    watcherIds: text().array().notNull().default(emptyTextArray),
    labelIds: text().array().notNull().default(emptyTextArray),
    /** `sales_teams` the deal belongs to. */
    departmentIds: text().array().notNull().default(emptyTextArray),
    branchIds: text().array().notNull().default(emptyTextArray),
    /** Core's customer and company. */
    customerId: text(),
    companyId: text(),
    /** Core file ids. */
    fileIds: text().array().notNull().default(emptyTextArray),
    brokerType: text({ enum: BROKER_TYPES }),
    brokerId: text(),
    score: doublePrecision(),
    /** The deal's own properties, by field key. */
    properties: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    /** Amount paid by payment type (cash, card, …), in the smallest unit. */
    payments: jsonb().$type<Record<string, number>>().notNull().default({}),
    /** Sum of the used lines' amounts, kept with the lines. */
    totalAmount: money().notNull().default(0),
    /** Sum of the lines not used yet. */
    unusedAmount: money().notNull().default(0),
    /** ISO 4217; the organisation's currency. */
    currency: text().notNull(),
    timeTrack: jsonb().$type<TimeTrack>(),
    relations: jsonb().$type<DealRelation[]>().notNull().default([]),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    updatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_deals_org_id_key').on(t.orgId, t.id),
    index('sales_deals_org_stage_idx').on(t.orgId, t.stageId, t.order),
    index('sales_deals_org_customer_idx').on(t.orgId, t.customerId),
    index('sales_deals_org_company_idx').on(t.orgId, t.companyId),
    index('sales_deals_org_close_idx').on(t.orgId, t.closeDate),
    index('sales_deals_org_assigned_idx').using('gin', t.assignedUserIds),
    uniqueIndex(DEAL_NUMBER_INDEX)
      .on(t.orgId, t.number)
      .where(sql`${t.number} is not null`),
    foreignKey({
      columns: [t.orgId, t.stageId],
      foreignColumns: [stages.orgId, stages.id],
      name: 'sales_deals_stage_fk',
    }),
  ],
);

/** A product or service on a deal. Amounts are in the deal's currency's smallest unit. */
export const dealLines = table(
  'deal_lines',
  {
    id: id(),
    orgId: orgId(),
    dealId: text().notNull(),
    /** Core's product; null for a line typed in by hand. */
    productId: text(),
    name: text().notNull(),
    unit: text(),
    quantity: quantity().notNull(),
    unitPrice: money().notNull(),
    discountPercent: doublePrecision().notNull().default(0),
    discount: money().notNull().default(0),
    /** What pricing plans took off, part of `discount`; restated whenever the lines change. */
    pricingDiscount: money().notNull().default(0),
    taxPercent: doublePrecision().notNull().default(0),
    tax: money().notNull().default(0),
    vatApplied: boolean().notNull().default(false),
    /** quantity × unitPrice − discount + tax. */
    amount: money().notNull(),
    /** Used lines count in the deal's total; the rest in its unused amount. */
    used: boolean().notNull().default(true),
    /** A free product a pricing plan gave; replaced whenever the lines change. */
    bonus: boolean().notNull().default(false),
    assignedUserId: text(),
    /** The `sales_teams` that sells or delivers this line. */
    branchId: text(),
    departmentId: text(),
    startDate: timestamp({ withTimezone: true }),
    endDate: timestamp({ withTimezone: true }),
    order: sortOrder(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('sales_deal_lines_org_deal_idx').on(t.orgId, t.dealId, t.order),
    index('sales_deal_lines_org_product_idx').on(t.orgId, t.productId),
    foreignKey({
      columns: [t.orgId, t.dealId],
      foreignColumns: [deals.orgId, deals.id],
      name: 'sales_deal_lines_deal_fk',
    }).onDelete('cascade'),
  ],
);

export const checklists = table(
  'checklists',
  {
    id: id(),
    orgId: orgId(),
    dealId: text().notNull(),
    title: text().notNull(),
    order: sortOrder(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sales_checklists_org_id_key').on(t.orgId, t.id),
    index('sales_checklists_org_deal_idx').on(t.orgId, t.dealId, t.order),
    foreignKey({
      columns: [t.orgId, t.dealId],
      foreignColumns: [deals.orgId, deals.id],
      name: 'sales_checklists_deal_fk',
    }).onDelete('cascade'),
  ],
);

export const checklistItems = table(
  'checklist_items',
  {
    id: id(),
    orgId: orgId(),
    checklistId: text().notNull(),
    content: text().notNull(),
    checked: boolean().notNull().default(false),
    order: sortOrder(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('sales_checklist_items_org_list_idx').on(t.orgId, t.checklistId, t.order),
    foreignKey({
      columns: [t.orgId, t.checklistId],
      foreignColumns: [checklists.orgId, checklists.id],
      name: 'sales_checklist_items_checklist_fk',
    }).onDelete('cascade'),
  ],
);
