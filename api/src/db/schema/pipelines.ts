import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { createdAt, emptyTextArray, id, orgId, paymentChoice, updatedAt } from '../columns.ts';
import { table } from '../table.ts';

export const VISIBILITIES = ['public', 'private'] as const;

/** Who may move a deal out of a stage to another: anyone, only `exitMemberIds`, or nobody. */
export const STAGE_EXIT_RULES = ['anyone', 'members', 'nobody'] as const;

/** How likely a deal in the stage is to close; `won` and `lost` end it. */
export const PROBABILITIES = [
  '10',
  '20',
  '30',
  '40',
  '50',
  '60',
  '70',
  '80',
  '90',
  'won',
  'lost',
] as const;

/** Open stages' colours, by position; core's lead stages use the same hues. */
export const STAGE_COLORS = [
  '#3b82f6',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#f97316',
  '#6366f1',
  '#14b8a6',
] as const;

/** A new stage's colour: green when won, grey when lost, else the palette by position. */
export const stageColor = (probability: (typeof PROBABILITIES)[number], order: number) =>
  probability === 'won'
    ? '#10b981'
    : probability === 'lost'
      ? '#94a3b8'
      : (STAGE_COLORS[order % STAGE_COLORS.length] ?? '#64748b');

/**
 * A way a pipeline's deals or a POS's orders are paid (card, transfer, points, QPay). A
 * programme's row may come in untitled and without a code; the save fills both
 * (`programPaymentRows`).
 */
export const PaymentType = z.object({
  type: z.string().trim().max(50).default(''),
  title: z.string().trim().max(100).default(''),
  icon: z.string().trim().max(60).optional(),
  /**
   * Pays with the points of this loyalty programme of core's. Its `type` is
   * `loyalty_<programId>`, so a payment names its programme whatever the rows say later.
   */
  programId: Id.nullish(),
  /** Points pay once the owner's balance reaches this many. */
  minBalance: z.int().min(1).max(1e9).nullish(),
  /** Points pay at most this percent of a sale. */
  maxShare: z.int().min(1).max(100).nullish(),
  /** Paid by an online invoice from core's payment gateways, never typed in. */
  online: z.boolean().optional(),
  /** Only for a sale with a customer. */
  mustCustomer: z.boolean().optional(),
  /** Never beside another payment on the same sale. */
  notSplit: z.boolean().optional(),
  /** Takes the customer's code (their QR) before it pays. */
  requireCode: z.boolean().optional(),
  /** Its share of the sale gets no eBarimt receipt. */
  skipEbarimt: z.boolean().optional(),
  /** Settings other plugins read, as 3.x kept them: `{ "preTax": true }` for a prepayment. */
  config: z.string().trim().max(1000).optional(),
});

export type PaymentType = z.infer<typeof PaymentType>;

/** A group of pipelines, such as one per sales team. */
export const boards = table(
  'boards',
  {
    id: id(),
    orgId: orgId(),
    name: text().notNull(),
    order: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_boards_org_id_key').on(t.orgId, t.id),
    index('sales_boards_org_order_idx').on(t.orgId, t.order),
  ],
);

export const pipelines = table(
  'pipelines',
  {
    id: id(),
    orgId: orgId(),
    boardId: text().notNull(),
    name: text().notNull(),
    order: integer().notNull().default(0),
    /**
     * Private: only `memberIds`, the members of `departmentIds` and `branchIds`,
     * and members who manage pipelines see it.
     */
    visibility: text({ enum: VISIBILITIES }).notNull().default('public'),
    memberIds: text().array().notNull().default(emptyTextArray),
    /** The pipeline's `sales_teams`; their supervisors see every deal of their members. */
    departmentIds: text().array().notNull().default(emptyTextArray),
    branchIds: text().array().notNull().default(emptyTextArray),
    watcherIds: text().array().notNull().default(emptyTextArray),
    bgColor: text(),
    /** Members see only deals they created or are assigned to, unless listed in `seeAllUserIds`. */
    onlyOwnDeals: boolean().notNull().default(false),
    /** Like `onlyOwnDeals`, and also the deals of the members of their own departments here. */
    onlyTeamDeals: boolean().notNull().default(false),
    seeAllUserIds: text().array().notNull().default(emptyTextArray),
    /** Deal numbers: `{year}{month}{day}` placeholders and a fixed text, then the counter padded to `numberSize`. */
    numberFormat: text(),
    numberSize: integer().notNull().default(0),
    lastNumber: integer().notNull().default(0),
    /** Products deals may add (core product and category ids); empty: any. */
    productCategoryIds: text().array().notNull().default(emptyTextArray),
    excludeCategoryIds: text().array().notNull().default(emptyTextArray),
    productIds: text().array().notNull().default(emptyTextArray),
    excludeProductIds: text().array().notNull().default(emptyTextArray),
    paymentTypes: jsonb().$type<PaymentType[]>().notNull().default([]),
    /** Its online invoices' gateways and its deals' eBarimt config. */
    ...paymentChoice(),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_pipelines_org_id_key').on(t.orgId, t.id),
    index('sales_pipelines_org_board_idx').on(t.orgId, t.boardId, t.order),
    foreignKey({
      columns: [t.orgId, t.boardId],
      foreignColumns: [boards.orgId, boards.id],
      name: 'sales_pipelines_board_fk',
    }).onDelete('cascade'),
  ],
);

export const stages = table(
  'stages',
  {
    id: id(),
    orgId: orgId(),
    pipelineId: text().notNull(),
    name: text().notNull(),
    order: integer().notNull().default(0),
    probability: text({ enum: PROBABILITIES }).notNull().default('10'),
    /** The board column's accent, a hex colour. */
    color: text().notNull().default('#64748b'),
    /** Private: the board shows it only to `memberIds`, `departmentIds` and pipeline managers. */
    visibility: text({ enum: VISIBILITIES }).notNull().default('public'),
    memberIds: text().array().notNull().default(emptyTextArray),
    departmentIds: text().array().notNull().default(emptyTextArray),
    /** Empty: every member who may change deals. */
    canMoveMemberIds: text().array().notNull().default(emptyTextArray),
    canEditMemberIds: text().array().notNull().default(emptyTextArray),
    /** Who may move a deal on from here, such as out of Won; pipeline managers always may. */
    exitRule: text({ enum: STAGE_EXIT_RULES }).notNull().default('anyone'),
    /** Those who may when `exitRule` is `members`. */
    exitMemberIds: text().array().notNull().default(emptyTextArray),
    code: text(),
    /** Days a deal should stay here; the board flags older ones. */
    age: integer(),
    /** Deal lines are ticked as used when a deal enters the stage. */
    defaultTick: boolean().notNull().default(false),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_stages_org_id_key').on(t.orgId, t.id),
    index('sales_stages_org_pipeline_idx').on(t.orgId, t.pipelineId, t.order),
    uniqueIndex('sales_stages_org_code_key')
      .on(t.orgId, t.pipelineId, t.code)
      .where(sql`${t.code} is not null`),
    foreignKey({
      columns: [t.orgId, t.pipelineId],
      foreignColumns: [pipelines.orgId, pipelines.id],
      name: 'sales_stages_pipeline_fk',
    }).onDelete('cascade'),
  ],
);

export const LABEL_NAME_INDEX = 'sales_labels_org_pipeline_name_key';

export const labels = table(
  'labels',
  {
    id: id(),
    orgId: orgId(),
    pipelineId: text().notNull(),
    name: text().notNull(),
    color: text().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex(LABEL_NAME_INDEX).on(t.orgId, t.pipelineId, sql`lower(${t.name})`, t.color),
    foreignKey({
      columns: [t.orgId, t.pipelineId],
      foreignColumns: [pipelines.orgId, pipelines.id],
      name: 'sales_labels_pipeline_fk',
    }).onDelete('cascade'),
  ],
);
