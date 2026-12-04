import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  CONTENT_TYPES,
  ebarimtProductGroups,
  ebarimtProductRules,
  ebarimtReceipts,
  ebarimtSettings,
  ebarimtStageConfigs,
  RECEIPT_KINDS,
  RECEIPT_STATUSES,
  STAGE_CONFIG_KINDS,
  TAX_TYPES,
  BuyerRules,
  Code,
  Percent,
  ReceiptOverrides,
} from '#/db/schema/ebarimt.ts';
import { FilterParam } from '@erxes/plugin-sdk/filter';
import { Id, Ids, Name } from '#/modules/shared.ts';

export const SettingsRow = createSelectSchema(ebarimtSettings).pick({
  checkTaxpayerUrl: true,
  skip: true,
  sendEmail: true,
  buyer: true,
  updatedBy: true,
  createdAt: true,
  updatedAt: true,
});

export const StageConfigRow = createSelectSchema(ebarimtStageConfigs).omit({ orgId: true });
export const RuleRow = createSelectSchema(ebarimtProductRules).omit({ orgId: true });
export const GroupRow = createSelectSchema(ebarimtProductGroups).omit({ orgId: true });
export const ReceiptRow = createSelectSchema(ebarimtReceipts).omit({ orgId: true });

/**
 * The taxpayer lookup (`getTinInfo`, `getInfo`): Erkhet's bridge to the tax office, which also
 * answers servers outside Mongolia.
 */
export const TAXPAYER_URL = 'https://ebarimt-bridge.erkhet.biz';

/** A company's registration or tax number, to look it up at the tax office. */
export const CompanyLookup = z.object({ no: z.string().trim().min(7).max(20) });

/** What the tax office knows of a company: its tax number, and its name if it has one. */
export const TaxpayerCompany = z.object({ tin: z.string(), name: z.string().nullable() });

/** How sales builds its receipts; where they go is core's eBarimt config. */
export const Settings = z.object({
  checkTaxpayerUrl: z.url().max(500).default(TAXPAYER_URL),
  skip: z.boolean().default(false),
  sendEmail: z.boolean().default(false),
  buyer: BuyerRules.default({}),
});

export const StageConfig = z.object({
  stageId: Id,
  kind: z.enum(STAGE_CONFIG_KINDS),
  title: Name,
  overrides: ReceiptOverrides.default({}),
});

const RuleFields = {
  title: Name,
  productIds: Ids.default([]),
  categoryIds: Ids.default([]),
  excludeProductIds: Ids.default([]),
  excludeCategoryIds: Ids.default([]),
  stageIds: Ids.default([]),
};

/** A `vat` rule sets a tax type (and code); a `ctax` rule sets a city tax percent. */
export const ProductRule = z
  .discriminatedUnion('kind', [
    z.object({
      ...RuleFields,
      kind: z.literal('vat'),
      taxType: z.enum(TAX_TYPES),
      taxCode: Code.nullish(),
    }),
    z.object({
      ...RuleFields,
      kind: z.literal('ctax'),
      taxPercent: Percent,
      taxCode: Code.nullish(),
    }),
  ])
  .refine((rule) => rule.productIds.length || rule.categoryIds.length, {
    message: 'Pick products or categories the rule applies to',
  });

export const ProductGroup = z
  .object({
    mainProductId: Id,
    subProductId: Id,
    order: z.number().default(0),
    active: z.boolean().default(true),
  })
  .refine((group) => group.mainProductId !== group.subProductId, {
    message: 'The main and sub product must differ',
  });

export const ReceiptFilters = z.object({
  contentType: z.enum(CONTENT_TYPES).optional(),
  contentId: Id.optional(),
  kind: z.enum(RECEIPT_KINDS).optional(),
  status: z.enum(RECEIPT_STATUSES).optional(),
  /** Receipts not returned or replaced. */
  active: z.boolean().optional(),
  search: z.string().trim().max(100).optional(),
  /** The filter bar's conditions on the fields in `receiptFilterFields`. */
  filter: FilterParam.optional(),
});

export type ReceiptFilters = z.infer<typeof ReceiptFilters>;
