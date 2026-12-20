import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { ebarimtStageConfigs } from '#/db/schema/ebarimt.ts';
import { erkhetPosConfigs, erkhetSettings, erkhetStageConfigs } from '#/db/schema/erkhet.ts';
import type { Credentials } from './erkhet-api.ts';
import type { PayConfig } from './payloads.ts';

export type ErkhetSettings = typeof erkhetSettings.$inferSelect;

type StageConfig = typeof erkhetStageConfigs.$inferSelect;

type PosConfig = typeof erkhetPosConfigs.$inferSelect;

/** The organisation's settings when Erkhet is on and connected; null otherwise. */
export const enabledSettings = async (tx: Tx) => {
  const [settings] = await tx.select().from(erkhetSettings);

  return settings?.enabled && settings.apiKey && settings.apiSecret && settings.apiToken
    ? settings
    : null;
};

export const credentialsOf = (settings: ErkhetSettings): Credentials => ({
  url: settings.url,
  apiKey: settings.apiKey,
  apiSecret: settings.apiSecret,
  apiToken: settings.apiToken,
});

/** A stage's or POS's settings over the organisation's. */
const merged = (settings: ErkhetSettings, own: StageConfig | PosConfig, preTaxTypes: string[]) => ({
  credentials: credentialsOf(settings),
  userEmail: own.userEmail ?? settings.userEmail,
  hasVat: own.hasVat ?? settings.hasVat,
  hasCityTax: own.hasCityTax ?? settings.hasCityTax,
  defaultCustomer: settings.defaultCustomer,
  pay: {
    defaultPay: own.defaultPay ?? settings.defaultPay,
    payFields: own.payFields,
    preTaxTypes,
  } satisfies PayConfig,
});

/** What entering the stage sends to Erkhet; null: nothing. */
export const stageConfigOf = async (tx: Tx, stageId: string) => {
  const settings = await enabledSettings(tx);

  if (!settings) return null;

  const [stage] = await tx
    .select()
    .from(erkhetStageConfigs)
    .where(eq(erkhetStageConfigs.stageId, stageId));

  if (!stage) return null;

  // A prepayment's receipt came from eBarimt's stage setting: its share is left off here too.
  const [receipts] = await tx
    .select({ overrides: ebarimtStageConfigs.overrides })
    .from(ebarimtStageConfigs)
    .where(eq(ebarimtStageConfigs.stageId, stageId));

  return { stage, ...merged(settings, stage, receipts?.overrides.preTaxPaymentTypes ?? []) };
};

/** How the POS's orders go to Erkhet; null when they don't. */
export const posConfigOf = async (tx: Tx, posId: string) => {
  const settings = await enabledSettings(tx);

  if (!settings) return null;

  const [own] = await tx.select().from(erkhetPosConfigs).where(eq(erkhetPosConfigs.posId, posId));

  return own?.enabled ? { pos: own, ...merged(settings, own, []) } : null;
};

/**
 * Whether the POS's till reads Erkhet's stock rather than core's: its Erkhet settings are on and
 * name a stock account and location. Every other POS reads core's.
 */
export const countsInErkhet = async (tx: Tx, posId: string) => {
  const config = await posConfigOf(tx, posId);

  return Boolean(config?.pos.account.trim() && config.pos.location.trim());
};
