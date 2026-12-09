import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import type { couponCampaigns } from '#/db/schema/coupons.ts';
import { mapInSequence } from '#/modules/shared.ts';
import { issueCodes } from '../coupons/issue.ts';
import { assertTiersByHand, type Program, tierName } from '../programs.ts';
import type { Owner, PointOwner } from '../schemas.ts';
import { ownerTier, setOwnerTier } from '../tiers.ts';
import { issueVouchers } from '../vouchers/lifecycle.ts';
import type { Campaign } from '../vouchers/terms.ts';
import {
  type LoyaltyAssignment,
  liveTier,
  rewardCampaign,
  rewardVoucherCampaign,
  rewardProgram,
} from './assignments.service.ts';

// What an assignment gives one owner. Points and a tier go into one of core's programmes: core is
// asked before the batch's transaction, each owner's points keyed by the assignment and the owner,
// so a batch delivered again gives nothing twice. A coupon code or a voucher is written in the
// batch's transaction, within its campaign's limit.

/** What each owner gets, checked once a batch: a programme or campaign that can't give fails it whole. */
export type Reward =
  | { kind: 'points'; program: Program; points: number; note: string }
  | { kind: 'tier'; program: Program; tier: string }
  | { kind: 'coupon'; campaign: typeof couponCampaigns.$inferSelect }
  | { kind: 'voucher'; campaign: Campaign };

/** Who started the run, else the assignment's maker: a voucher's history names them. */
export interface AssignmentVia {
  createdBy: string;
  viaId: string;
}

/** An assignment's column its reward can't do without; the row's checks keep it set. */
const column = <T>(value: T | null, what: string): T => {
  if (value === null) {
    throw new ORPCError('BAD_REQUEST', { message: `The assignment has no ${what}` });
  }

  return value;
};

/**
 * The reward a run gives, checked against core's `programmes` for sales; its voucher campaign must
 * give vouchers `at` the run: now, or later.
 */
export const prepareReward = async (
  tx: Tx,
  assignment: LoyaltyAssignment,
  programs: Program[],
  at = new Date(),
): Promise<Reward> => {
  if (assignment.reward === 'coupon') {
    const campaignId = column(assignment.couponCampaignId, 'coupon campaign');

    return { kind: 'coupon', campaign: await rewardCampaign(tx, campaignId, true) };
  }

  if (assignment.reward === 'voucher') {
    const campaignId = column(assignment.voucherCampaignId, 'voucher campaign');

    return { kind: 'voucher', campaign: await rewardVoucherCampaign(tx, campaignId, at) };
  }

  const program = rewardProgram(
    programs,
    column(assignment.programId, 'programme'),
    assignment.ownerType,
  );

  if (assignment.reward === 'points') {
    return {
      kind: 'points',
      program,
      points: column(assignment.points, 'points'),
      note: (assignment.description || assignment.title).slice(0, 500),
    };
  }

  assertTiersByHand(program);

  const tier = column(assignment.tier, 'tier');

  if (!liveTier(program, tier)) {
    throw new ORPCError('BAD_REQUEST', { message: `Tier "${tier}" is gone from ${program.name}` });
  }

  return { kind: 'tier', program, tier };
};

/** One owner's award as the row keeps it. */
export type Outcome = {
  status: 'awarded' | 'skipped';
  reason: string | null;
  entryId: string | null;
  couponId: string | null;
  voucherId: string | null;
  tier: string | null;
};

/** What an award gave: none of it when it gave nothing. */
export const nothingGiven = { entryId: null, couponId: null, voucherId: null, tier: null };

type Given = Pick<Outcome, 'entryId' | 'couponId' | 'voucherId' | 'tier'>;

const awarded = (given: Partial<Given>): Outcome => ({
  status: 'awarded',
  reason: null,
  ...nothingGiven,
  ...given,
});

const skipped = (reason: string): Outcome => ({
  status: 'skipped',
  reason,
  ...nothingGiven,
});

/** Core said no for this owner (one it no longer has, an archived programme): skipped with why. */
const refusedBy = (error: unknown) =>
  error instanceof ORPCError && error.status >= 400 && error.status < 500 ? error : null;

/** The tier, raised only: an owner holding it, or a higher one, keeps theirs. */
const giveTier = async (
  orgId: string,
  reward: Extract<Reward, { kind: 'tier' }>,
  owner: PointOwner,
) => {
  const { program, tier } = reward;
  const held = await ownerTier(orgId, program, owner);
  const now = await setOwnerTier(orgId, { program, owner, tier, onlyUp: true });

  if (now !== tier) return skipped(`Keeps the higher tier ${tierName(program, now) ?? ''}`);

  return held === tier
    ? skipped(`Already in ${tierName(program, tier) ?? tier}`)
    : awarded({ tier });
};

/** The points, keyed by the assignment and the owner: an owner gets an assignment once. */
const givePoints = async (
  orgId: string,
  reward: Extract<Reward, { kind: 'points' }>,
  owner: PointOwner,
  assignment: LoyaltyAssignment,
) => {
  const { entry } = await core
    .forOrg(orgId)
    .loyalty.earn({
      programId: reward.program.id,
      ...owner,
      points: reward.points,
      dedupeKey: `assignment:${assignment.id}:${owner.ownerType}:${owner.ownerId}`,
      targetType: 'assignment',
      targetId: assignment.id,
      note: reward.note,
    })
    .catch(passCoreError('loyalty'));

  return awarded({ entryId: entry.id });
};

/**
 * What core gives each owner of a points or tier reward, asked before the batch's transaction.
 * An owner core refuses is skipped with why; core out of reach throws, so the job runs the
 * batch again.
 */
export const giveInCore = async (
  orgId: string,
  reward: Reward,
  assignment: LoyaltyAssignment,
  ownerIds: string[],
) => {
  const { ownerType } = assignment;

  if ((reward.kind !== 'points' && reward.kind !== 'tier') || ownerType === 'user') {
    return new Map<string, Outcome>();
  }

  const outcomes = await mapInSequence(ownerIds, async (ownerId) => {
    const owner = { ownerType, ownerId };

    try {
      const outcome =
        reward.kind === 'points'
          ? await givePoints(orgId, reward, owner, assignment)
          : await giveTier(orgId, reward, owner);

      return [ownerId, outcome] as const;
    } catch (error) {
      const refused = refusedBy(error);

      if (!refused) throw error;

      // The key was taken before: this assignment gave the owner its points already.
      if (refused.code === 'DEDUPE_MISMATCH') return [ownerId, awarded({})] as const;

      return [ownerId, skipped(refused.message)] as const;
    }
  });

  return new Map(outcomes);
};

/**
 * One voucher of the campaign, in the assignment's name. An owner at the campaign's limit gets
 * none and is skipped with why.
 */
const giveVoucher = async (
  tx: Tx,
  orgId: string,
  reward: Extract<Reward, { kind: 'voucher' }>,
  owner: Owner,
  via: AssignmentVia,
) => {
  const { issued, refused } = await issueVouchers(tx, orgId, reward.campaign, [owner], {
    by: { userId: via.createdBy },
    source: 'assignment',
    sourceId: via.viaId,
  });

  const [voucher] = issued;

  if (voucher) return awarded({ voucherId: voucher.id });

  const [refusal] = refused;

  if (!refusal) throw new Error('No voucher was given');

  return skipped(refusal.reason);
};

/**
 * Gives the owner the reward in the batch's transaction: a coupon code or a voucher; a points or
 * tier reward core gave already (`given`).
 */
export const giveReward = async (
  tx: Tx,
  orgId: string,
  reward: Reward,
  owner: Owner,
  via: AssignmentVia & { given: Outcome | undefined },
): Promise<Outcome> => {
  if (reward.kind === 'coupon') {
    const [coupon] = await issueCodes(tx, orgId, reward.campaign, 1, owner);

    if (!coupon) throw new Error('No coupon code was made');

    return awarded({ couponId: coupon.id });
  }

  if (reward.kind === 'voucher') return giveVoucher(tx, orgId, reward, owner, via);

  if (!via.given) throw new Error('Core gave this owner nothing yet');

  return via.given;
};
