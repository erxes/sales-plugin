import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { ebarimtSettings, ebarimtStageConfigs } from '#/db/schema/ebarimt.ts';
import { TAXPAYER_URL } from './schemas.ts';

type Settings = typeof ebarimtSettings.$inferSelect;

/** The settings a receipt is built with: the organisation's, then its stage's changes. */
const mergeConfig = (
  settings: Settings,
  overrides: (typeof ebarimtStageConfigs.$inferSelect)['overrides'] = {},
) => ({
  posApiUrl: settings.posApiUrl,
  checkTaxpayerUrl: settings.checkTaxpayerUrl,
  companyName: overrides.companyName ?? settings.companyName,
  merchantTin: overrides.merchantTin ?? settings.merchantTin,
  districtCode: overrides.districtCode ?? settings.districtCode,
  posNo: overrides.posNo ?? settings.posNo,
  branchNo: overrides.branchNo ?? settings.branchNo,
  vatPercent:
    (overrides.hasVat ?? settings.hasVat) ? (overrides.vatPercent ?? settings.vatPercent) : 0,
  cityTaxPercent:
    (overrides.hasCityTax ?? settings.hasCityTax)
      ? (overrides.cityTaxPercent ?? settings.cityTaxPercent)
      : 0,
  classificationCode: overrides.classificationCode ?? settings.classificationCode,
  skip: overrides.skip ?? settings.skip,
  sendEmail: overrides.sendEmail ?? settings.sendEmail,
  buyer: { ...settings.buyer, ...overrides.buyer },
  paymentCodes: overrides.paymentCodes ?? {},
  preTaxPaymentTypes: overrides.preTaxPaymentTypes ?? [],
});

export type ReceiptConfig = ReturnType<typeof mergeConfig>;

/** Where the organisation looks companies up: its settings' tax office, or the national one. */
export const taxpayerUrl = async (tx: Tx) => {
  const [settings] = await tx
    .select({ url: ebarimtSettings.checkTaxpayerUrl })
    .from(ebarimtSettings);

  return settings?.url ?? TAXPAYER_URL;
};

/** The organisation's settings when eBarimt is on; null otherwise. */
export const enabledSettings = async (tx: Tx) => {
  const [settings] = await tx.select().from(ebarimtSettings);

  return settings?.enabled ? settings : null;
};

/** What entering the stage does: issue (`put`) or return receipts; null: nothing. */
export const stageAction = async (tx: Tx, stageId: string) => {
  const settings = await enabledSettings(tx);

  if (!settings) return null;

  const [stage] = await tx
    .select()
    .from(ebarimtStageConfigs)
    .where(eq(ebarimtStageConfigs.stageId, stageId));

  return stage ? { kind: stage.kind, config: mergeConfig(settings, stage.overrides) } : null;
};

/** The settings for a receipt issued in `stageId`, or outside any stage (a POS order). */
export const receiptConfig = async (tx: Tx, stageId: string | null) => {
  if (stageId) {
    const action = await stageAction(tx, stageId);

    return action?.kind === 'put' ? action.config : null;
  }

  const settings = await enabledSettings(tx);

  return settings ? mergeConfig(settings) : null;
};
