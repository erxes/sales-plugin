import type { EbarimtSettings } from '@erxes/core-contract';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  ebarimtSettings,
  ebarimtStageConfigs,
  type ReceiptOverrides,
} from '#/db/schema/ebarimt.ts';
import { TAXPAYER_URL } from './schemas.ts';

/** How sales builds receipts: the organisation's saved settings, else the defaults. */
export const behaviourOf = async (tx: Tx) => {
  const [saved] = await tx
    .select({
      checkTaxpayerUrl: ebarimtSettings.checkTaxpayerUrl,
      skip: ebarimtSettings.skip,
      sendEmail: ebarimtSettings.sendEmail,
      buyer: ebarimtSettings.buyer,
    })
    .from(ebarimtSettings);

  return saved ?? { checkTaxpayerUrl: TAXPAYER_URL, skip: false, sendEmail: false, buyer: {} };
};

type Behaviour = Awaited<ReturnType<typeof behaviourOf>>;

/**
 * The VAT and city tax a config charges: a tax its switch turns off is none, whatever percent the
 * config keeps for it.
 */
export const chargedTaxes = (taxpayer: EbarimtSettings) => ({
  vatPercent: taxpayer.hasVat ? taxpayer.vatPercent : 0,
  cityTaxPercent: taxpayer.hasCityTax ? taxpayer.cityTaxPercent : 0,
});

/**
 * The settings a receipt is built with: core's eBarimt config (its PosAPI and merchant), sales'
 * own settings, then its stage's changes.
 */
export const receiptConfig = (
  taxpayer: EbarimtSettings,
  behaviour: Behaviour,
  overrides: ReceiptOverrides = {},
) => ({
  ebarimtId: taxpayer.id,
  posApiUrl: taxpayer.posApiUrl,
  merchantTin: taxpayer.merchantTin,
  districtCode: taxpayer.districtCode,
  posNo: taxpayer.posNo,
  branchNo: taxpayer.branchNo,
  ...chargedTaxes(taxpayer),
  classificationCode: taxpayer.classificationCode,
  checkTaxpayerUrl: behaviour.checkTaxpayerUrl,
  skip: overrides.skip ?? behaviour.skip,
  sendEmail: overrides.sendEmail ?? behaviour.sendEmail,
  buyer: { ...behaviour.buyer, ...overrides.buyer },
  paymentCodes: overrides.paymentCodes ?? {},
  preTaxPaymentTypes: overrides.preTaxPaymentTypes ?? [],
});

export type ReceiptConfig = ReturnType<typeof receiptConfig>;

/** Where the organisation looks companies up: its settings' tax office, or the national one. */
export const taxpayerUrl = async (tx: Tx) => (await behaviourOf(tx)).checkTaxpayerUrl;

/** What entering the stage does: issue (`put`) or return receipts, and its changes; null: nothing. */
export const stageAction = async (tx: Tx, stageId: string) => {
  const [stage] = await tx
    .select({ kind: ebarimtStageConfigs.kind, overrides: ebarimtStageConfigs.overrides })
    .from(ebarimtStageConfigs)
    .where(eq(ebarimtStageConfigs.stageId, stageId));

  return stage ?? null;
};

/** Why a sale's receipt can't go out: no eBarimt config in core, or the one it names is off. */
export const noTaxpayer = (taxpayer: EbarimtSettings | null) =>
  taxpayer
    ? `The eBarimt config ${taxpayer.name} is turned off`
    : 'No eBarimt config: add one in Settings › eBarimt';
