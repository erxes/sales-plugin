import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  CONTENT_TYPES,
  ebarimtProductGroups,
  ebarimtProductRules,
  ebarimtReceipts,
  ebarimtSettings,
  ebarimtStageConfigs,
  PAYMENT_CODES,
  RECEIPT_KINDS,
  RECEIPT_STATUSES,
  STAGE_CONFIG_KINDS,
  TAX_TYPES,
  type BuyerRules,
  type ReceiptOverrides,
} from '#/db/schema/ebarimt.ts';
import { FilterParam } from '@erxes/plugin-sdk/filter';
import { Id, Ids, Name } from '#/modules/shared.ts';

export const SettingsRow = createSelectSchema(ebarimtSettings).omit({ orgId: true });
export const StageConfigRow = createSelectSchema(ebarimtStageConfigs).omit({ orgId: true });
export const RuleRow = createSelectSchema(ebarimtProductRules).omit({ orgId: true });
export const GroupRow = createSelectSchema(ebarimtProductGroups).omit({ orgId: true });
export const ReceiptRow = createSelectSchema(ebarimtReceipts).omit({ orgId: true });

const Code = z.string().trim().max(50);
const Percent = z.number().min(0).max(100);
const PropertyKey = z.string().trim().min(1).max(100);

const Buyer = z.object({
  billTypeField: PropertyKey.optional(),
  regNoField: PropertyKey.optional(),
  useDealCompany: z.boolean().optional(),
}) satisfies z.ZodType<BuyerRules>;

const Overridable = {
  companyName: z.string().trim().min(1).max(200),
  merchantTin: z
    .string()
    .trim()
    .regex(/^\d{11,14}$/, 'A tax number has 11 to 14 digits'),
  districtCode: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'A district code has 4 digits'),
  posNo: Code,
  branchNo: Code,
  hasVat: z.boolean(),
  vatPercent: Percent,
  hasCityTax: z.boolean(),
  cityTaxPercent: Percent,
  classificationCode: z
    .string()
    .trim()
    .regex(/^\d{7}$/, 'A classification code has 7 digits'),
  skip: z.boolean(),
  sendEmail: z.boolean(),
  buyer: Buyer,
};

/** What a stage may change in the organisation's settings. */
const Overrides = z
  .object(Overridable)
  .partial()
  .extend({
    paymentCodes: z.record(z.string().max(50), z.enum(PAYMENT_CODES)).optional(),
    preTaxPaymentTypes: z.array(z.string().max(50)).max(50).optional(),
  }) satisfies z.ZodType<ReceiptOverrides>;

/** The tax office's taxpayer lookup. */
export const TAXPAYER_URL = 'https://api.ebarimt.mn/api/info/check';

/** A company's registration or tax number, to look it up at the tax office. */
export const CompanyLookup = z.object({ no: z.string().trim().min(7).max(20) });

/** What the tax office knows of a company: its tax number, and its name if it has one. */
export const TaxpayerCompany = z.object({ tin: z.string(), name: z.string().nullable() });

export const Settings = z.object({
  ...Overridable,
  posNo: Code.default(''),
  branchNo: Code.default(''),
  hasVat: z.boolean().default(true),
  vatPercent: Percent.default(10),
  hasCityTax: z.boolean().default(false),
  cityTaxPercent: Percent.default(0),
  skip: z.boolean().default(false),
  sendEmail: z.boolean().default(false),
  buyer: Buyer.default({}),
  enabled: z.boolean().default(true),
  posApiUrl: z.url().max(500),
  checkTaxpayerUrl: z.url().max(500).default(TAXPAYER_URL),
  companyRd: Code.default(''),
});

export const StageConfig = z.object({
  stageId: Id,
  kind: z.enum(STAGE_CONFIG_KINDS),
  title: Name,
  overrides: Overrides.default({}),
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
