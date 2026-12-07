import { type CoreCall, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import type { ActionOutput } from '#/db/schema/automations.ts';
import { VALIDITY_UNITS, voucherCampaigns } from '#/db/schema/vouchers.ts';
import { LOYALTY_ACTIONS } from '#/loyalty-manifest.ts';
import { Id, notFound } from '#/modules/shared.ts';
import type { FollowUp } from '#/orpc.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './scores/earn.ts';
import type { ScoreSkip } from './scores/earnTable.ts';
import { recordPurchase } from './scores/purchases.ts';
import { settleKey, underRecordLock } from './scores/settlements.ts';
import type { Owner } from './schemas.ts';
import { issueVouchers } from './vouchers/lifecycle.ts';
import { addValidity, type Campaign, expiresAt, notIssuing } from './vouchers/terms.ts';

// Loyalty's automation actions; `modules/automations/actions.ts` runs them once per key. Giving
// points and setting a tier by hand are core's own actions.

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
 * What a deal or POS order earns the run's owner under a campaign's earning table, in core. For
 * a record core keeps one standing earning per campaign: earning again (the deal moved, edited)
 * moves only the difference. Without a record the points are given once, keyed by the run.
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
  const walletId = prepared.wallet.id;

  if (!target) {
    if (!earned.points) {
      return once(async () => ({
        points: 0,
        skipped: describeSkips(earned.skips) || 'nothing to earn',
      }));
    }

    const { entry } = await core
      .forOrg(caller.orgId)
      .loyalty.earn({
        walletId,
        ...owner,
        points: earned.points,
        dedupeKey: `automation:${key}`,
        ruleRef: fields.campaignId,
        reason: prepared.campaign.title,
        breakdown: earned.breakdown,
      })
      .catch(passCoreError('loyalty'));

    return once(async () => ({ entryId: entry.id, points: earned.points }));
  }

  const settleTarget = { ...target, walletId, ...owner, direction: 'earn' as const };
  const amount = earned.points ? earned.amount : 0;

  const { refused, points } = await underRecordLock(caller.orgId, target, (tx) =>
    settleKey(
      tx,
      caller.orgId,
      { ...settleTarget, ruleRef: fields.campaignId },
      { points: earned.points, amount },
    ),
  );

  if (refused) throw refused;

  const output: ActionOutput = points
    ? { points }
    : { points: 0, skipped: describeSkips(earned.skips) || 'nothing to earn' };

  return once(async () => output);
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
  [LOYALTY_ACTIONS.giveVoucher]: giveVoucher,
};
