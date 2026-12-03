import type { CoreCall } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { ActionOutput } from '#/db/schema/automations.ts';
import { VALIDITY_UNITS, voucherCampaigns } from '#/db/schema/vouchers.ts';
import { LOYALTY_ACTIONS } from '#/loyalty-manifest.ts';
import { Id, notFound } from '#/modules/shared.ts';
import { type FollowUp, runInOrg } from '#/orpc.ts';
import { mayEarn } from './eligibility.ts';
import type { Via } from './events.ts';
import { applyScoreChange } from './ledger.ts';
import { requalifyEarners } from './qualify/run.ts';
import { earn, prepareEarn } from './scores/earn.ts';
import type { ScoreSkip } from './scores/earnTable.ts';
import { recordPurchase } from './scores/purchases.ts';
import type { Owner } from './schemas.ts';
import type { TierBand } from '#/db/schema/scores.ts';
import { applyOwnerTier, tierForPurchase } from './tiers.ts';
import { issueVouchers } from './vouchers/lifecycle.ts';
import { addValidity, type Campaign, expiresAt, notIssuing } from './vouchers/terms.ts';
import { activeWallet } from './wallets.service.ts';

// Loyalty's automation actions; `modules/automations/actions.ts` runs them once per key.

export type Caller = Pick<CoreCall, 'orgId' | 'userId'> &
  Partial<Pick<CoreCall, 'automationId' | 'runId'>>;

export type Once = (
  work: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<ActionOutput>,
) => Promise<ActionOutput>;

export type Subject = { type: string; id: string } | null | undefined;

/** Automation inputs arrive as strings from templates; empty means not set. */
const blank = (value: unknown) => (value === '' || value === null ? undefined : value);

const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());

const GivePoints = z.object({
  walletId: Id,
  points: z.coerce.number().positive('Points to give must be more than zero').max(1e9),
  description: optional(z.string().max(500)),
});

const EarnPoints = z.object({
  campaignId: Id,
  rowKeys: optional(z.union([Id.transform((key) => [key]), z.array(Id).max(50)])),
  dealId: optional(Id),
  orderId: optional(Id),
});

const Band = z.object({
  tier: z.string().min(1),
  min: z.coerce.number().nullish(),
  max: z.coerce.number().nullish(),
}) satisfies z.ZodType<TierBand>;

/** The JSON the builder's field holds, as text or already parsed. */
const Bands = z.union([
  z.array(Band).max(50),
  z
    .string()
    .transform((text, context): unknown => {
      try {
        return text.trim() ? JSON.parse(text) : [];
      } catch {
        context.addIssue({ code: 'custom', message: 'Amount bands must be JSON' });

        return z.NEVER;
      }
    })
    .pipe(z.array(Band).max(50)),
]);

const SetTier = z.object({
  walletId: Id,
  tier: optional(z.string().max(64)),
  keepHigherTier: optional(
    z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]),
  ),
  bands: optional(Bands),
  totalAmount: optional(z.coerce.number()),
  startDate: optional(z.coerce.date()),
  endDate: optional(z.coerce.date()),
});

const GiveVoucher = z.object({
  campaignId: Id,
  /** The step's own term, from when the voucher is given; none: the campaign's. */
  validityCount: optional(z.coerce.number().int().min(1).max(1000)),
  validityUnit: optional(z.enum(VALIDITY_UNITS)),
});

/** The run's customer or company; null for a run about anything else. */
const subjectOwner = (subject: Subject): Owner | null =>
  subject?.type === 'customer' || subject?.type === 'company'
    ? { ownerType: subject.type, ownerId: subject.id }
    : null;

/** The run's customer or company owns the account; a run without one cannot act. */
const ownerOf = (subject: Subject): Owner => {
  const owner = subjectOwner(subject);

  if (!owner) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'This step needs the run’s customer or company',
    });
  }

  return owner;
};

/** An automation acts for its owner; the entries say which automation did it. */
const automationVia = (caller: Caller): Via => ({
  createdBy: caller.userId,
  viaType: 'automation',
  viaId: caller.automationId ?? null,
  runId: caller.runId ?? null,
});

type Handler = (
  caller: Caller,
  once: Once,
  input: unknown,
  subject: Subject,
) => Promise<ActionOutput>;

/**
 * Gives a set number of points with no campaign: no earning table, tier column or cap. The
 * wallet's own rules still apply: who may earn, frozen accounts and expiry.
 */
const givePoints: Handler = async (caller, once, input, subject) => {
  const fields = GivePoints.parse(input);
  const owner = ownerOf(subject);
  const wallet = await runInOrg(caller.orgId, (tx) => activeWallet(tx, fields.walletId));

  if (!(await mayEarn(caller.orgId, wallet, owner))) {
    return { skipped: 'not-eligible', points: 0 };
  }

  return once(async (tx, afterCommit) => {
    const via = automationVia(caller);

    const applied = await applyScoreChange(tx, caller.orgId, {
      walletId: wallet.id,
      owner,
      action: 'add',
      points: fields.points,
      description: fields.description ?? null,
      via,
    });

    afterCommit(() =>
      requalifyEarners(caller.orgId, { walletId: wallet.id, owners: [owner], via }),
    );

    return { entryId: applied.entry.id, points: applied.entry.points, balance: applied.next };
  });
};

/** Why an earning gave nothing, as the run's history shows it. */
const describeSkips = (skips: ScoreSkip[]) =>
  skips
    .map((skip) => {
      switch (skip.reason) {
        case 'no-tier-value':
          return `no value for tier ${skip.tier}`;
        case 'conditions-not-met':
          return `conditions not met: ${skip.rows.map((row) => `${row.name} (${row.unmet})`).join(', ')}`;
        case 'no-amount':
          return `no ${skip.amountSource} amount`;
        case 'held-past-reset':
          return `spendable only after the next reset (${skip.resetsAt})`;
        default:
          return skip.reason;
      }
    })
    .join('; ');

/**
 * What a deal or POS order earns the run's owner under a campaign's earning table. A purchase
 * earned again (the deal moved, edited) moves only the difference.
 */
const earnPoints: Handler = async (caller, once, input, subject) => {
  const fields = EarnPoints.parse(input);
  const owner = ownerOf(subject);

  const { purchase, target } = await runInOrg(caller.orgId, (tx) => recordPurchase(tx, fields));

  const request = {
    campaignId: fields.campaignId,
    owner,
    purchase,
    rowKeys: fields.rowKeys,
    target,
  };

  const prepared = await prepareEarn(caller.orgId, request);

  return once(async (tx, afterCommit): Promise<ActionOutput> => {
    const via = automationVia(caller);
    const result = await earn(tx, caller.orgId, request, prepared, via);

    if (!result.entry)
      return { points: 0, skipped: describeSkips(result.skips) || 'nothing to earn' };

    const { walletId } = result.entry;

    afterCommit(() => requalifyEarners(caller.orgId, { walletId, owners: [owner], via }));

    return { entryId: result.entry.id, points: result.points };
  });
};

/** A fixed tier, or the tier whose band holds the purchase amount; loyalty never picks one itself. */
const setTier: Handler = async (caller, once, input, subject) => {
  const fields = SetTier.parse(input);
  const owner = ownerOf(subject);

  return once(async (tx): Promise<ActionOutput> => {
    const wallet = await activeWallet(tx, fields.walletId);

    const outcome = fields.tier
      ? { tier: fields.tier }
      : tierForPurchase(
          wallet.tiers,
          { bands: fields.bands ?? [], startDate: fields.startDate, endDate: fields.endDate },
          fields.totalAmount ?? null,
        );

    if ('skip' in outcome) return { changed: false, skipped: outcome.skip };

    const result = await applyOwnerTier(tx, caller.orgId, {
      wallet,
      owner,
      tier: outcome.tier,
      keepHigher: fields.keepHigherTier ?? false,
      via: automationVia(caller),
    });

    return { changed: result.changed, fromTier: result.from, toTier: result.to };
  });
};

/** The step's own term from `now`, never past the campaign's finish date of use; null: none. */
const stepEnd = (campaign: Campaign, fields: z.infer<typeof GiveVoucher>, now: Date) => {
  if (!fields.validityCount) return null;

  const end = addValidity(now, fields.validityCount, fields.validityUnit ?? 'day');
  const { finishDateOfUse } = campaign;

  return finishDateOfUse && finishDateOfUse < end ? finishDateOfUse : end;
};

/**
 * One voucher of a campaign for the run's customer or company, in the automation's name. A run
 * about neither, a campaign that gives none now and an owner at its limit are skipped with why.
 */
const giveVoucher: Handler = async (caller, once, input, subject) => {
  const fields = GiveVoucher.parse(input);
  const owner = subjectOwner(subject);

  if (!owner) return { voucherId: null, skipped: 'The run has no customer or company' };

  return once(async (tx): Promise<ActionOutput> => {
    const now = new Date();

    // Locked, as issuing locks it: it can't stop giving between this check and the voucher.
    const [campaign] = await tx
      .select()
      .from(voucherCampaigns)
      .where(eq(voucherCampaigns.id, fields.campaignId))
      .for('update');

    if (!campaign) throw notFound('voucher campaign');

    const why = notIssuing(campaign, now);

    if (why) return { voucherId: null, skipped: why };

    const { issued, refused } = await issueVouchers(tx, caller.orgId, campaign, [owner], {
      by: { userId: caller.userId },
      source: 'automation',
      sourceId: caller.runId ?? null,
      endsAt: stepEnd(campaign, fields, now),
    });

    const [voucher] = issued;

    if (voucher) {
      return {
        voucherId: voucher.id,
        expiresAt: expiresAt(voucher, campaign)?.toISOString() ?? null,
      };
    }

    const [refusal] = refused;

    if (!refusal) throw new Error('No voucher was given');

    return { voucherId: null, skipped: refusal.reason };
  });
};

export const LOYALTY_HANDLERS: Record<string, Handler> = {
  [LOYALTY_ACTIONS.givePoints]: givePoints,
  [LOYALTY_ACTIONS.earnPoints]: earnPoints,
  [LOYALTY_ACTIONS.setTier]: setTier,
  [LOYALTY_ACTIONS.giveVoucher]: giveVoucher,
};
