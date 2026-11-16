import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  ERKHET_CONTENT_TYPES,
  ERKHET_DATE_KINDS,
  ERKHET_PAY_FIELDS,
  ERKHET_RETURN_KINDS,
  ERKHET_STAGE_KINDS,
  ERKHET_SYNC_STATUSES,
  erkhetPosConfigs,
  erkhetSettings,
  erkhetStageConfigs,
  erkhetSyncLogs,
  type MoveRule,
} from '#/db/schema/erkhet.ts';
import { ListFilterParam } from '#/modules/listFilter.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';

/** The settings as members see them: the secret and token stay on the server. */
export const SettingsRow = createSelectSchema(erkhetSettings)
  .omit({ orgId: true, apiSecret: true, apiToken: true })
  .extend({ hasSecret: z.boolean() });

export const StageConfigRow = createSelectSchema(erkhetStageConfigs).omit({ orgId: true });
export const PosConfigRow = createSelectSchema(erkhetPosConfigs).omit({ orgId: true });
export const SyncLogRow = createSelectSchema(erkhetSyncLogs).omit({ orgId: true });

const Code = z.string().trim().max(100);
const Email = z.email().max(200);
const PayFields = z.record(z.string().trim().min(1).max(50), z.enum(ERKHET_PAY_FIELDS));

/** Accounts and categories: Erkhet's codes, comma-separated where it takes several. */
const Codes = {
  costAccount: Code.default(''),
  saleAccount: Code.default(''),
  productCategoryCode: Code.default(''),
  defaultCustomer: Code.default(''),
  customerCategoryCode: Code.default(''),
  companyCategoryCode: Code.default(''),
  customerDefaultName: Code.default(''),
};

/** The secret and token are needed the first time; left out later, the saved ones stay. */
export const Settings = z.object({
  enabled: z.boolean().default(true),
  url: z.url().max(500),
  apiKey: z.string().trim().min(1).max(200),
  apiSecret: z.string().trim().min(1).max(200).optional(),
  apiToken: z.string().trim().min(1).max(500).optional(),
  userEmail: Email,
  defaultPay: z.enum(ERKHET_PAY_FIELDS).default('debtAmount'),
  hasVat: z.boolean().default(false),
  hasCityTax: z.boolean().default(false),
  ...Codes,
});

const MoveRuleInput = z.object({
  branchId: Id.nullable(),
  departmentId: Id.nullable(),
  account: Code,
  location: Code,
  moveAccount: Code,
  moveLocation: Code,
}) satisfies z.ZodType<MoveRule>;

/** What each stage sends; null fields fall back to the settings. */
export const StageConfig = z.object({
  stageId: Id,
  kind: z.enum(ERKHET_STAGE_KINDS),
  title: Name,
  userEmail: Email.nullish(),
  defaultPay: z.enum(ERKHET_PAY_FIELDS).nullish(),
  payFields: PayFields.default({}),
  dateKind: z.enum(ERKHET_DATE_KINDS).default('now'),
  returnKind: z.enum(ERKHET_RETURN_KINDS).default('note'),
  hasVat: z.boolean().nullish(),
  hasCityTax: z.boolean().nullish(),
  ruleIds: Ids.default([]),
  moveRules: z.array(MoveRuleInput).max(200).default([]),
  responseField: z.string().trim().min(1).max(100).nullish(),
});

export const PosConfig = z.object({
  posId: Id,
  enabled: z.boolean().default(true),
  userEmail: Email.nullish(),
  defaultPay: z.enum(ERKHET_PAY_FIELDS).nullish(),
  payFields: PayFields.default({}),
  account: Code.default(''),
  location: Code.default(''),
  hasVat: z.boolean().nullish(),
  hasCityTax: z.boolean().nullish(),
  ruleIds: Ids.default([]),
});

export const SyncLogFilters = z.object({
  contentType: z.enum(ERKHET_CONTENT_TYPES).optional(),
  contentId: Id.optional(),
  status: z.enum(ERKHET_SYNC_STATUSES).optional(),
  /** Matches the error, the action and what went and came back. */
  search: z.string().trim().max(100).optional(),
  /** The filter bar's conditions on the fields in `syncLogFilterFields`. */
  filter: ListFilterParam.optional(),
});

export type SyncLogFilters = z.infer<typeof SyncLogFilters>;
