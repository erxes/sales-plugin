import { ORPCError } from '@orpc/server';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyAssignments } from '#/db/schema/assignments.ts';
import type { Tier } from '#/db/schema/loyalty.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyDealRules } from '#/db/schema/scores.ts';
import type { QualifySettings, Wallet, WalletFields } from '../schemas.ts';

// What a wallet whose tiers follow purchases must hold: a threshold on each tier, rising from
// the lowest, and nothing else moving its tiers. Deal tier rules, a POS's tier, an assignment's
// tier and a period reset of tiers would fight the measure, so they are refused while it is
// on; members may still set a tier by hand, which holds until the owner is next requalified.

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

type Thresholds = QualifySettings & { tiers: WalletFields['tiers'] };

/**
 * Every tier has a threshold, each above the one below; the lowest may be blank or 0, which
 * every owner reaches.
 */
export const checkThresholds = (fields: Thresholds) => {
  if (!fields.tierMeasure) return;

  if (fields.tierWindow === 'rolling' && !fields.tierWindowMonths) {
    throw refuse('A rolling window needs a number of months');
  }

  if (!fields.tiers.length) throw refuse('Add the tiers members reach');

  let below = fields.tiers[0]?.threshold ?? 0;

  for (const tier of fields.tiers.slice(1)) {
    if (tier.threshold === null) throw refuse(`Give the "${tier.name}" tier a threshold`);

    if (tier.threshold <= below) {
      throw refuse(`The "${tier.name}" tier needs a threshold above the tier below it`);
    }

    below = tier.threshold;
  }
};

/**
 * The thresholds, and the reset: a reset that clears or lowers tiers would undo what the
 * measure gave, so a wallet with a measure keeps each account's tier at a reset.
 */
export const checkQualification = (
  fields: Thresholds & Pick<WalletFields, 'resetPeriod' | 'resetTierTo'>,
) => {
  checkThresholds(fields);

  if (fields.tierMeasure && fields.resetPeriod !== 'never' && fields.resetTierTo !== 'keep') {
    throw refuse('Tiers that follow purchases stay at a reset: keep each account’s tier');
  }
};

/** A listed tier's threshold as saved: none without a measure, the lowest's blank as 0. */
export const savedThreshold = (
  threshold: number | null,
  order: number,
  measured: boolean,
): Pick<Tier, 'threshold'> =>
  measured ? { threshold: threshold ?? (order === 0 ? 0 : null) } : {};

/** The columns the settings save; without a measure they are cleared. */
export const qualifyValues = (fields: QualifySettings) =>
  fields.tierMeasure
    ? {
        tierMeasure: fields.tierMeasure,
        tierWindow: fields.tierWindow,
        tierWindowMonths: fields.tierWindow === 'rolling' ? fields.tierWindowMonths : null,
        tierCountsFrom: fields.tierCountsFrom,
        tierOnlyUp: fields.tierOnlyUp,
      }
    : {
        tierMeasure: null,
        tierWindow: 'lifetime' as const,
        tierWindowMonths: null,
        tierCountsFrom: null,
        tierOnlyUp: false,
      };

/** Refuses a measure on a wallet whose tiers deal tier rules, a POS or an assignment set. */
export const assertNoTierRules = async (tx: Tx, walletId: string) => {
  const [rule] = await tx
    .select({ id: loyaltyDealRules.id })
    .from(loyaltyDealRules)
    .where(eq(loyaltyDealRules.walletId, walletId))
    .limit(1);

  if (rule) {
    throw refuse(
      'Deal tier rules set this wallet’s tiers. Remove them before tiers follow purchases.',
    );
  }

  const [till] = await tx
    .select({ name: pos.name })
    .from(pos)
    .where(sql`${pos.earnTier} ->> 'walletId' = ${walletId}`)
    .limit(1);

  if (till) {
    throw refuse(
      `POS "${till.name}" sets this wallet’s tiers. Clear its tier before tiers follow purchases.`,
    );
  }

  // One finished can run again (Run now): only an archived one never gives tiers again.
  const [assignment] = await tx
    .select({ title: loyaltyAssignments.title })
    .from(loyaltyAssignments)
    .where(
      and(
        eq(loyaltyAssignments.walletId, walletId),
        eq(loyaltyAssignments.reward, 'tier'),
        ne(loyaltyAssignments.status, 'archived'),
      ),
    )
    .limit(1);

  if (assignment) {
    throw refuse(
      `Assignment "${assignment.title}" gives this wallet’s tiers. Archive it before tiers follow purchases.`,
    );
  }
};

const qualifyKey = (wallet: Wallet) =>
  JSON.stringify([
    wallet.tierMeasure,
    wallet.tierWindow,
    wallet.tierWindowMonths,
    wallet.tierCountsFrom?.getTime() ?? null,
    wallet.tierOnlyUp,
    wallet.tiers.filter((tier) => !tier.deprecated).map((tier) => [tier.key, tier.threshold]),
  ]);

/** Whether a save changed what sets the wallet's tiers, so its owners are requalified. */
export const requalifies = (previous: Wallet | undefined, wallet: Wallet) =>
  wallet.tierMeasure !== null &&
  wallet.archivedAt === null &&
  (!previous || qualifyKey(previous) !== qualifyKey(wallet));
