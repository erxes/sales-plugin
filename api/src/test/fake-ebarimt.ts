import { randomUUID } from 'node:crypto';
import type {
  EbarimtLineTaxInfo,
  EbarimtProductGroup,
  EbarimtReceipt,
  EbarimtSettings,
  RecordedReceipt,
} from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/** Core's eBarimt configs, per organisation, the default first, for `fakeCore`. */
const configs = new Map<string, EbarimtSettings[]>();

const configsOf = (orgId: string) => configs.get(orgId) ?? [];

/**
 * Adds an eBarimt config in core, as Settings › eBarimt would: the first one, or one with
 * `isDefault`, becomes the default.
 */
export const addEbarimtConfig = (
  orgId: string,
  fields: Partial<EbarimtSettings> & { posApiUrl: string },
): EbarimtSettings => {
  const now = new Date().toISOString();
  const existing = configsOf(orgId);

  const config: EbarimtSettings = {
    id: randomUUID(),
    name: 'Main shop',
    isDefault: !existing.length,
    status: 'active',
    taxpayerUrl: 'https://ebarimt-bridge.erkhet.biz',
    pointsAs: 'payment',
    companyName: 'Shop LLC',
    merchantTin: '12345678901',
    posNo: '',
    districtCode: '0101',
    branchNo: '',
    hasVat: true,
    vatPercent: 10,
    hasCityTax: false,
    cityTaxPercent: 0,
    classificationCode: '1234567',
    createdAt: now,
    updatedAt: now,
    ...fields,
  };

  const kept = config.isDefault
    ? existing.map((other) => ({ ...other, isDefault: false }))
    : existing;

  configs.set(
    orgId,
    [...kept, config].toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault)),
  );

  return config;
};

/** Changes a config in core, as staff would on Settings › eBarimt. */
export const editEbarimtConfig = (orgId: string, id: string, fields: Partial<EbarimtSettings>) => {
  configs.set(
    orgId,
    configsOf(orgId).map((config) => (config.id === id ? { ...config, ...fields } : config)),
  );
};

/** The receipts plugins recorded in core's register, per organisation, by their dedupe key. */
const recorded = new Map<
  string,
  Map<string, { input: RecordedReceipt; receipt: EbarimtReceipt }>
>();

const recordedOf = (orgId: string) => {
  let found = recorded.get(orgId);

  if (!found) {
    found = new Map();
    recorded.set(orgId, found);
  }

  return found;
};

/** What the plugin recorded in core's register in an organisation, oldest first. */
export const coreRegister = (orgId: string) => [...recordedOf(orgId).values()];

/** `down` makes core's register out of reach, as core restarting. */
export const register = { down: false };

const record = (orgId: string, input: RecordedReceipt) => {
  if (register.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

  const kept = recordedOf(orgId);
  const first = kept.get(input.dedupeKey);

  if (first) return { receipt: first.receipt, created: false };

  const earlier = [...kept.values()].find((one) => one.receipt.id === input.previousId);

  if (input.previousId && earlier?.receipt.inactiveAt !== null) {
    throw new ORPCError('CONFLICT', { status: 409, message: 'RECEIPT_NOT_IN_FORCE' });
  }

  const now = new Date().toISOString();

  const receipt: EbarimtReceipt = {
    id: randomUUID(),
    invoiceId: null,
    settingsId: input.settingsId ?? null,
    kind: input.kind,
    status: input.status,
    previousId: input.previousId ?? null,
    buyerType: input.buyerType,
    customerTin: input.customerTin ?? null,
    customerName: input.customerName ?? null,
    consumerNo: input.consumerNo ?? null,
    totalAmount: input.totalAmount,
    totalVat: input.totalVat ?? 0,
    totalCityTax: input.totalCityTax ?? 0,
    billId: input.billId ?? null,
    billDate: input.billDate ?? null,
    qrData: input.qrData ?? null,
    error: input.error ?? null,
    inactiveAt: null,
    createdAt: now,
    updatedAt: now,
    source: 'sales',
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    referenceNumber: input.referenceNumber ?? null,
    currency: 'MNT',
    recorded: true,
  };

  if (earlier && input.status === 'success') earlier.receipt.inactiveAt = now;

  kept.set(input.dedupeKey, { input, receipt });

  return { receipt, created: true };
};

/** What core's product rules make of each product, per organisation: its exception, if any. */
const productTaxes = new Map<string, Map<string, EbarimtLineTaxInfo>>();

const productTaxesOf = (orgId: string) => {
  let found = productTaxes.get(orgId);

  if (!found) {
    found = new Map();
    productTaxes.set(orgId, found);
  }

  return found;
};

/** Taxes the product otherwise, as a product rule in core would (null: as its sale). */
export const setProductTax = (
  orgId: string,
  productId: string,
  exception: EbarimtLineTaxInfo | null,
) => {
  if (exception) productTaxesOf(orgId).set(productId, exception);
  else productTaxesOf(orgId).delete(productId);
};

/** `down` makes core's eBarimt taxes out of reach, as core restarting. */
export const taxes = { down: false };

/** Core's `ebarimt.taxInfo`: the config's base, and each line's exception by its product. */
const taxInfo = (
  orgId: string,
  input: { ebarimtId?: string; lines: { productId?: string | null }[] },
) => {
  if (taxes.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

  const config = configsOf(orgId).find((each) =>
    input.ebarimtId ? each.id === input.ebarimtId : each.isDefault,
  );

  if (!config && input.ebarimtId) throw new ORPCError('NOT_FOUND', { status: 404 });

  if (!config) throw new ORPCError('EBARIMT_NOT_SET_UP', { status: 409 });

  return {
    taxInfo: {
      ebarimtId: config.id,
      hasVat: config.hasVat,
      vatPercent: config.hasVat ? config.vatPercent : 0,
      hasCtax: config.hasCityTax,
      ctaxPercent: config.hasCityTax ? config.cityTaxPercent : 0,
    },
    lines: input.lines.map(
      (line) => (line.productId && productTaxesOf(orgId).get(line.productId)) || null,
    ),
  };
};

/** Core's product groups, per organisation, in the order they apply. */
const groups = new Map<string, EbarimtProductGroup[]>();

/** Puts a main and a sub product on one receipt line, as Settings › Integrations › eBarimt would. */
export const addProductGroup = (
  orgId: string,
  fields: Pick<EbarimtProductGroup, 'mainProductId' | 'subProductId'> &
    Partial<EbarimtProductGroup>,
) => {
  const now = new Date().toISOString();

  const group: EbarimtProductGroup = {
    id: randomUUID(),
    sortOrder: 0,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...fields,
  };

  groups.set(
    orgId,
    [...(groups.get(orgId) ?? []), group].toSorted((a, b) => a.sortOrder - b.sortOrder),
  );

  return group;
};

/** Organisations whose core keeps its product groups from plugins, as cores before #11261 do. */
export const groupsKept = new Set<string>();

/** Organisations whose core can't list its product groups now, as when it restarts. */
export const groupsDown = new Set<string>();

/** Core's `ebarimt.productGroups`, one page of `limit` from after `cursor` (a group's id). */
const productGroups = (
  orgId: string,
  input: { isActive?: boolean; limit?: number; cursor?: string },
) => {
  if (groupsKept.has(orgId)) {
    throw new ORPCError('MEMBERS_ONLY', { status: 400, message: 'Plugins cannot do this' });
  }

  if (groupsDown.has(orgId)) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

  const all = (groups.get(orgId) ?? []).filter(
    (group) => input.isActive === undefined || group.isActive === input.isActive,
  );

  const from = input.cursor ? all.findIndex((group) => group.id === input.cursor) + 1 : 0;
  const data = all.slice(from, from + (input.limit ?? 30));
  const last = data.at(-1);

  return {
    data: data.map((group) => ({
      ...group,
      main: { code: null, name: group.mainProductId },
      sub: { code: null, name: group.subProductId },
    })),
    pageInfo: {
      hasNextPage: from + data.length < all.length,
      hasPreviousPage: from > 0,
      startCursor: data[0]?.id ?? null,
      endCursor: last?.id ?? null,
    },
  };
};

export const fakeEbarimt = (orgId: string) => ({
  configs: async () => ({ data: configsOf(orgId) }),
  recordReceipt: async (input: RecordedReceipt) => record(orgId, input),
  taxInfo: async (input: { ebarimtId?: string; lines: { productId?: string | null }[] }) =>
    taxInfo(orgId, input),
  productGroups: async (input: { isActive?: boolean; limit?: number; cursor?: string }) =>
    productGroups(orgId, input),
});
