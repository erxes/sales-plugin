import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  CONTENT_TYPES,
  ebarimtReceipts,
  ebarimtSettings,
  ebarimtStageConfigs,
  RECEIPT_KINDS,
  RECEIPT_STATUSES,
  STAGE_CONFIG_KINDS,
  BuyerRules,
  ReceiptOverrides,
} from '#/db/schema/ebarimt.ts';
import { FilterParam } from '@erxes/plugin-sdk/filter';
import { Id, Name } from '#/modules/shared.ts';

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
