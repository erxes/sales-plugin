import { type CoreCall, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import type { ActionOutput } from '#/db/schema/automations.ts';
import type { TierBand } from '#/db/schema/scores.ts';
import { VALIDITY_UNITS, voucherCampaigns } from '#/db/schema/vouchers.ts';
import { LOYALTY_ACTIONS } from '#/loyalty-manifest.ts';
import { Id, notFound } from '#/modules/shared.ts';
import type { FollowUp } from '#/orpc.ts';
import { assertTiersByHand, liveProgram, salesPrograms } from './programs.ts';
import { tierForPurchase } from './scores/bands.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './scores/earn.ts';
import type { ScoreSkip } from './scores/earnTable.ts';
import { recordPurchase } from './scores/purchases.ts';
import { keepRow, ofSlot, settle, underPointsLock } from './scores/standing.ts';
import type { PointOwner } from './schemas.ts';
import { ownerTier, setOwnerTier } from './tiers.ts';
import { issueVouchers } from './vouchers/lifecycle.ts';
import { addValidity, type Campaign, expiresAt, notIssuing } from './vouchers/terms.ts';

// Loyalty's automation actions; `modules/automations/actions.ts` runs them once per key. Giving
// points by hand is core's own action.

export type Caller = Pick<CoreCall, 'orgId' | 'userId'> &
  Partial<Pick<CoreCall, 'automationId' | 'runId'>>;

export type Once = (
  work: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<ActionOutput>,
) => Promise<ActionOutput>;

export type Subject = { type: string; id: string } | null | undefined;

/** Automation inputs arrive as strings from templates; empty means not set. */
const blank = (value: unknown) => (value === '' || value === null ? undefined : value);

const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());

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
  programId: Id,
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
const subjectOwner = (subject: Subject): PointOwner | null =>
  subject?.type === 'customer' || subject?.type === 'company'
    ? { ownerType: subject.type, ownerId: subject.id }
    : null;

/** The run's customer or company holds the points; a run without one cannot act. */
const ownerOf = (subject: Subject): PointOwner => {
  const owner = subjectOwner(subject);

  if (!owner) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'This step needs the run’s customer or company',
    });
  }

  return owner;
};

/** `key`: core's Idempotency-Key for the run's step. */
type Handler = (
  caller: Caller,
  once: Once,
  input: unknown,
  subject: Subject,
  key: string,
) => Promise<ActionOutput>;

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
        default:
          return skip.reason;
      }
    })
    .join('; ');

/**
 * What a deal or POS order earns the run's owner under a campaign's earning table, in core. A
 * record stands at one earning per campaign: earning again (the deal moved, edited) moves only the
 * difference. Without a record the points are given once, keyed by the run's step.
 */
const earnPoints: Handler = async (caller, once, input, subject, key) => {
  const fields = EarnPoints.parse(input);
  const owner = ownerOf(subject);
  const { purchase, target } = await withOrg(caller.orgId, (tx) => recordPurchase(tx, fields));

  const request: EarnRequest = {
    campaignId: fields.campaignId,
    owner,
    purchase,
    rowKeys: fields.rowKeys,
    target,
  };

  const prepared = await prepareEarn(caller.orgId, request);
  const earned = await previewEarn(caller.orgId, request, prepared);
  const skipped = describeSkips(earned.skips) || 'nothing to earn';

  if (!target) {
    if (!earned.points) return once(async () => ({ points: 0, skipped }));

    const { entry } = await core
      .forOrg(caller.orgId)
      .loyalty.earn({
        programId: prepared.program.id,
        ...owner,
        points: earned.points,
        dedupeKey: `automation:${key}`,
        note: prepared.campaign.title,
      })
      .catch(passCoreError('loyalty'));

    return once(async () => ({ entryId: entry.id, points: earned.points }));
  }

  const row = { kind: 'earn' as const, ref: fields.campaignId, ...owner };

  await underPointsLock(caller.orgId, target, async (tx) => {
    await keepRow(tx, caller.orgId, target, row, {
      programId: prepared.program.id,
      points: earned.points,
      amount: earned.amount,
      basis: earned.basis && { ...earned.basis, automation: true },
    });

    // Its own earning alone: a write of the record core refuses (a till's points payment) is
    // the record's to settle, not the step's.
    await settle(tx, caller.orgId, target, { strict: true, only: ofSlot(target, row) });
  });

  const output: ActionOutput = earned.points ? { points: earned.points } : { points: 0, skipped };

  return once(async () => output);
};

/**
 * A fixed tier, or the tier whose amount band holds the purchase, in a programme without
 * thresholds; with `keepHigherTier` an owner holding a higher one keeps it.
 */
const setTier: Handler = async (caller, once, input, subject) => {
  const fields = SetTier.parse(input);
  const owner = ownerOf(subject);
  const program = liveProgram(await salesPrograms(caller.orgId), fields.programId);

  assertTiersByHand(program);

  const outcome = fields.tier
    ? { tier: fields.tier }
    : tierForPurchase(
        program.tiers,
        { bands: fields.bands ?? [], startDate: fields.startDate, endDate: fields.endDate },
        fields.totalAmount ?? null,
      );

  if ('skip' in outcome) return once(async () => ({ changed: false, skipped: outcome.skip }));

  const fromTier = await ownerTier(caller.orgId, program, owner);

  const toTier = await setOwnerTier(caller.orgId, {
    program,
    owner,
    tier: outcome.tier,
    onlyUp: fields.keepHigherTier ?? false,
  });

  return once(async () => ({ changed: toTier !== fromTier, fromTier, toTier }));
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
  [LOYALTY_ACTIONS.earnPoints]: earnPoints,
  [LOYALTY_ACTIONS.setTier]: setTier,
  [LOYALTY_ACTIONS.giveVoucher]: giveVoucher,
};
