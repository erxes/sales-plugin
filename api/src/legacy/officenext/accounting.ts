import { z } from 'zod';
import {
  type ebarimtProductRules,
  type ebarimtStageConfigs,
  type ReceiptOverrides,
  RULE_KINDS,
  TAX_TYPES,
} from '#/db/schema/ebarimt.ts';
import {
  type ERKHET_CONTENT_TYPES,
  ERKHET_PAY_FIELDS,
  type erkhetSettings,
  type erkhetStageConfigs,
  type erkhetSyncLogs,
} from '#/db/schema/erkhet.ts';
import {
  Bool,
  type Context,
  type Converted,
  firstTime,
  Id,
  Ids,
  IMPORTER,
  invalid,
  Json,
  type MapKind,
  mapIds,
  mapOne,
  Num,
  Text,
  When,
  withoutSecrets,
} from './common.ts';

/**
 * eBarimt and Erkhet: tax rules, the stage configs (old `configs` by stage id), the Erkhet
 * connection without its credentials, and the Erkhet sync history.
 */

const payField = (value: unknown) =>
  ERKHET_PAY_FIELDS.find((field) => field === Text.parse(value)) ?? null;

const LegacyRule = z.object({
  id: Id,
  title: Text,
  kind: Text,
  productIds: Ids,
  productCategoryIds: Ids,
  excludeProductIds: Ids,
  excludeCategoryIds: Ids,
  tagIds: Ids,
  excludeTagIds: Ids,
  taxType: Text,
  taxCode: Text,
  taxPercent: Num,
  createdAt: When,
});

export const convertRule = (
  doc: unknown,
  context: Context,
): Converted<typeof ebarimtProductRules.$inferInsert> => {
  const parsed = LegacyRule.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const rule = parsed.data;
  const kind = RULE_KINDS.find((value) => value === rule.kind);

  if (!kind) return { skip: `unknown kind ${rule.kind}` };

  // City tax rules carried `taxType: 'ctax'`; only VAT rules have a tax type now.
  const taxType = kind === 'vat' ? TAX_TYPES.find((value) => value === rule.taxType) : null;

  if (taxType === undefined) return { skip: `unknown tax type ${rule.taxType}` };

  return {
    notes: rule.tagIds.length + rule.excludeTagIds.length > 0 ? ['tag filters left out'] : [],
    row: {
      id: rule.id,
      orgId: context.orgId,
      title: rule.title ?? 'Tax rule',
      kind,
      productIds: mapIds(context, 'product', rule.productIds),
      categoryIds: mapIds(context, 'product_category', rule.productCategoryIds),
      excludeProductIds: mapIds(context, 'product', rule.excludeProductIds),
      excludeCategoryIds: mapIds(context, 'product_category', rule.excludeCategoryIds),
      taxType,
      taxCode: kind === 'vat' ? rule.taxCode : null,
      taxPercent: kind === 'ctax' ? rule.taxPercent : null,
      createdBy: IMPORTER,
      createdAt: firstTime(rule.id, rule.createdAt),
    },
  };
};

const LegacyStageConfig = z.object({
  stageId: Text,
  title: Text,
  userEmail: Text,
  defaultPay: Text,
  hasVat: z.unknown().optional(),
  hasCitytax: z.unknown().optional(),
  vatPercent: Num,
  cityTaxPercent: Num,
  companyName: Text,
  defaultGSCode: Text,
  skipPutData: Bool,
  responseField: Text,
});

const flag = (value: unknown) => (typeof value === 'boolean' ? value : null);

/** One entry of an old stage config (`configs.value[stageId]`), kept by the stage id. */
const parseStageConfig = (stageId: string, value: unknown) => {
  const parsed = LegacyStageConfig.safeParse(value);

  return parsed.success ? { ...parsed.data, stageId: parsed.data.stageId ?? stageId } : null;
};

/** `stageInEbarimt` (put) and `returnStageInEbarimt` (return). */
export const convertEbarimtStage = (
  stageId: string,
  value: unknown,
  kind: 'put' | 'return',
  context: Context,
): Converted<typeof ebarimtStageConfigs.$inferInsert> => {
  const config = parseStageConfig(stageId, value);

  if (!config?.stageId) return { skip: 'invalid stage config' };

  const overrides: ReceiptOverrides = {
    companyName: config.companyName ?? undefined,
    hasVat: flag(config.hasVat) ?? undefined,
    vatPercent: config.vatPercent ?? undefined,
    hasCityTax: flag(config.hasCitytax) ?? undefined,
    cityTaxPercent: config.cityTaxPercent ?? undefined,
    classificationCode: config.defaultGSCode ?? undefined,
    skip: config.skipPutData || undefined,
  };

  return {
    notes: [
      'district name and registration number left out: PosAPI 3 takes a district code and TIN',
    ],
    row: {
      id: `${config.stageId}/ebarimt`,
      orgId: context.orgId,
      stageId: config.stageId,
      kind,
      title: config.title ?? 'eBarimt',
      overrides,
      createdBy: IMPORTER,
    },
  };
};

/** `ebarimtConfig` (sale), `stageInMoveConfig` (move) and `returnEbarimtConfig` (return). */
export const convertErkhetStage = (
  stageId: string,
  value: unknown,
  kind: 'sale' | 'move' | 'return',
  context: Context,
): Converted<typeof erkhetStageConfigs.$inferInsert> => {
  const config = parseStageConfig(stageId, value);

  if (!config?.stageId) return { skip: 'invalid stage config' };

  // `customFieldsData.<field id>`: the deal property Erkhet's refusal goes to.
  const responseField = config.responseField?.replace(/^customFieldsData\./, '') ?? null;

  return {
    row: {
      id: `${config.stageId}/erkhet`,
      orgId: context.orgId,
      stageId: config.stageId,
      kind,
      title: config.title ?? 'Erkhet',
      userEmail: config.userEmail,
      defaultPay: payField(config.defaultPay),
      hasVat: flag(config.hasVat),
      hasCityTax: flag(config.hasCitytax),
      responseField: responseField ? context.mapId('field', responseField) : null,
      createdBy: IMPORTER,
    },
  };
};

const LegacyErkhet = z.object({
  getRemainderApiUrl: Text,
  costAccount: Text,
  saleAccount: Text,
  productCategoryCode: Text,
  customerCategoryCode: Text,
  companyCategoryCode: Text,
  defaultCustomer: Text,
  customerDefaultName: Text,
});

/**
 * The `ERKHET` config, off and without its key, secret and token: members enter them again.
 * The user documents go in as is the sale stage's.
 */
export const convertErkhetSettings = (
  value: unknown,
  userEmail: string | null,
  context: Context,
): Converted<typeof erkhetSettings.$inferInsert> => {
  const parsed = LegacyErkhet.safeParse(value);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const config = parsed.data;
  const origin = config.getRemainderApiUrl ? URL.parse(config.getRemainderApiUrl)?.origin : null;

  return {
    notes: ['credentials left out; turned off until they are entered'],
    row: {
      orgId: context.orgId,
      enabled: false,
      url: origin ?? 'https://erkhet.biz',
      apiKey: '',
      apiSecret: '',
      apiToken: '',
      userEmail: userEmail ?? '',
      costAccount: config.costAccount ?? '',
      saleAccount: config.saleAccount ?? '',
      productCategoryCode: config.productCategoryCode ?? '',
      customerCategoryCode: config.customerCategoryCode ?? '',
      companyCategoryCode: config.companyCategoryCode ?? '',
      defaultCustomer: config.defaultCustomer ?? '',
      customerDefaultName: config.customerDefaultName ?? '',
      updatedBy: IMPORTER,
    },
  };
};

/** Old content types of sync logs, by the record they name now; categories and members have none. */
const SYNC_CONTENT: Record<
  string,
  { type: (typeof ERKHET_CONTENT_TYPES)[number]; kind: MapKind | null }
> = {
  'cards:deal': { type: 'deal', kind: null },
  'sales:deal': { type: 'deal', kind: null },
  'pos:order': { type: 'pos_order', kind: null },
  'core:product': { type: 'product', kind: 'product' },
  'products:product': { type: 'product', kind: 'product' },
  'core:customer': { type: 'customer', kind: 'customer' },
  'contacts:customer': { type: 'customer', kind: 'customer' },
  'core:company': { type: 'company', kind: 'company' },
  'contacts:company': { type: 'company', kind: 'company' },
};

const LegacySyncLog = z.object({
  id: Id,
  contentType: Text,
  contentId: Text,
  sendData: Json,
  responseData: Json,
  responseStr: Text,
  error: Text,
  createdBy: Text,
  createdAt: When,
});

export const convertSyncLog = (
  doc: unknown,
  context: Context,
): Converted<typeof erkhetSyncLogs.$inferInsert> => {
  const parsed = LegacySyncLog.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const log = parsed.data;
  const content = log.contentType ? SYNC_CONTENT[log.contentType] : undefined;

  if (!content)
    return { skip: `content type ${log.contentType} has no place in sales_erkhet_sync_logs` };

  if (!log.contentId) return { skip: 'no content id' };

  const response = log.responseData ?? (log.responseStr ? { text: log.responseStr } : null);

  return {
    row: {
      id: log.id,
      orgId: context.orgId,
      key: `officenext/${log.id}`,
      contentType: content.type,
      contentId: content.kind ? context.mapId(content.kind, log.contentId) : log.contentId,
      action: Text.parse(log.sendData?.action) ?? 'unknown',
      status: log.error ? 'failed' : 'success',
      request: log.sendData ? withoutSecrets(log.sendData) : null,
      response,
      error: log.error,
      sentAt: firstTime(log.id, log.createdAt),
      createdBy: mapOne(context, 'user', log.createdBy),
      createdAt: firstTime(log.id, log.createdAt),
    },
  };
};
