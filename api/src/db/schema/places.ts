import { foreignKey, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { stages } from './pipelines.ts';

// Product places: when a deal enters a stage, its lines are split into whole
// packages, given the branch and department that sell them, and printed as
// one slip per branch and department.

/** Which products a rule covers; empty lists cover every product. */
export interface ProductScope {
  /** These categories and the ones under them. */
  categoryIds: string[];
  excludeCategoryIds: string[];
  excludeProductIds: string[];
}

/** Splits a line of whole packages and some loose units into a line of each. */
export type SplitRule = ProductScope;

/** The branch and department a matching line goes to; the last rule that matches wins. */
export interface PlaceRule extends ProductScope {
  branchId: string | null;
  departmentId: string | null;
  /** Quantity above this, and below the next. */
  moreThanQuantity: number | null;
  lessThanQuantity: number | null;
  /** Unit price in the smallest unit, above this and below the next. */
  moreThanPrice: number | null;
  lessThanPrice: number | null;
  /** Less than one package, or at least one; needs `packageField`. */
  packages: 'less' | 'at_least' | null;
}

/** One slip: the lines of a branch and department; null matches lines with none. */
export interface PrintGroup {
  branchId: string | null;
  departmentId: string | null;
}

export interface PrintRule {
  headerText: string;
  footerText: string;
  /** No groups: one slip with every line. */
  groups: PrintGroup[];
}

export const stagePlaces = table(
  'stage_places',
  {
    id: id(),
    orgId: orgId(),
    stageId: text().notNull(),
    /** The product custom field with how many units make a package. */
    packageField: text(),
    split: jsonb().$type<SplitRule>(),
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
