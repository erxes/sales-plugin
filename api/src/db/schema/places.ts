import { foreignKey, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { Id, Ids } from '#/modules/shared.ts';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { stages } from './pipelines.ts';

// Product places: when a deal enters a stage, its lines are split into whole
// packages, given the branch and department that sell them, and printed as
// one slip per branch and department.

/**
 * Which products a rule covers: in one of the categories (or under it), carrying one of the tags
 * and held by one of the product views, an empty list meaning any. An excluded product, category
 * or tag is never covered.
 */
export const ProductScope = z.object({
  /** These categories and the ones under them. */
  categoryIds: Ids.default([]),
  /** Core's product tags: a product with any of them. */
  tagIds: Ids.default([]),
  /** Core's shared product views (the old segments): a product one of them holds now. */
  viewIds: Ids.default([]),
  excludeCategoryIds: Ids.default([]),
  excludeTagIds: Ids.default([]),
  excludeProductIds: Ids.default([]),
});

export type ProductScope = z.infer<typeof ProductScope>;

const Bound = z.number().min(0).nullable().default(null);

/** The branch and department a matching line goes to; the last rule that matches wins. */
export const PlaceRule = ProductScope.extend({
  branchId: Id.nullable().default(null),
  departmentId: Id.nullable().default(null),
  /** Quantity above this, and below the next. */
  moreThanQuantity: Bound,
  lessThanQuantity: Bound,
  /** Unit price in the smallest unit, above this and below the next. */
  moreThanPrice: Bound,
  lessThanPrice: Bound,
  /** Less than one package, or at least one; needs `packageField`. */
  packages: z.enum(['less', 'at_least']).nullable().default(null),
});

export type PlaceRule = z.infer<typeof PlaceRule>;

/** One slip: the lines of a branch and department; null matches lines with none. */
const PrintGroup = z.object({ branchId: Id.nullable(), departmentId: Id.nullable() });

export type PrintGroup = z.infer<typeof PrintGroup>;

export const PrintRule = z.object({
  headerText: z.string().max(2000).default(''),
  footerText: z.string().max(2000).default(''),
  /** No groups: a slip for each branch and department the lines went to. */
  groups: z.array(PrintGroup).max(50).default([]),
});

export type PrintRule = z.infer<typeof PrintRule>;

export const stagePlaces = table(
  'stage_places',
  {
    id: id(),
    orgId: orgId(),
    stageId: text().notNull(),
    /**
     * The id of core's product field with how many units make a package: an id, since a member
     * may rename the key. Read by key where the rules run.
     */
    packageField: text(),
    /** Splits a line of whole packages and some loose units into a line of each. */
    split: jsonb().$type<ProductScope>(),
    places: jsonb().$type<PlaceRule[]>().notNull().default([]),
    print: jsonb().$type<PrintRule>(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_stage_places_org_stage_key').on(t.orgId, t.stageId),
    foreignKey({
      columns: [t.orgId, t.stageId],
      foreignColumns: [stages.orgId, stages.id],
      name: 'sales_stage_places_stage_fk',
    }).onDelete('cascade'),
  ],
);
