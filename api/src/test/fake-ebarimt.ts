import { randomUUID } from 'node:crypto';
import type { EbarimtSettings } from '@erxes/core-contract';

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
    vatPercent: 10,
    cityTaxPercent: 0,
    classificationCode: '1234567',
    rules: [],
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

export const fakeEbarimt = (orgId: string) => ({
  configs: async () => ({ data: configsOf(orgId) }),
});
