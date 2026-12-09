import { randomUUID } from 'node:crypto';
import type { EbarimtReceipt, EbarimtSettings, RecordedReceipt } from '@erxes/core-contract';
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
    taxpayerUrl: 'https://ebarimt-bridge.erkhet.biz',
    pointsAs: 'payment',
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

export const fakeEbarimt = (orgId: string) => ({
  configs: async () => ({ data: configsOf(orgId) }),
  recordReceipt: async (input: RecordedReceipt) => record(orgId, input),
});
