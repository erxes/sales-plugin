import { ORPCError } from '@orpc/server';
import type { Tx } from '#/db/client.ts';
import type { couponCampaigns } from '#/db/schema/coupons.ts';
import { ownerAccount } from '../accounts.service.ts';
import { issueCodes } from '../coupons/issue.ts';
import type { Via } from '../events.ts';
import { applyScoreChange } from '../ledger.ts';
import type { Owner, Wallet } from '../schemas.ts';
import { applyOwnerTier } from '../tiers.ts';
import { issueVouchers } from '../vouchers/lifecycle.ts';
import type { Campaign } from '../vouchers/terms.ts';
import { tierName } from '../wallets.service.ts';
import {
  assertTierReward,
  type LoyaltyAssignment,
  liveTier,
  rewardCampaign,
  rewardVoucherCampaign,
  rewardWallet,
} from './assignments.service.ts';

// What an assignment gives one owner, inside the run's transaction: points into a wallet, a code
// of a coupon campaign that only their sales use, a voucher of a campaign within its owner limit,
// or a wallet's tier, keeping a higher one.

/** What each owner gets, checked once a batch: a wallet or campaign that can't give fails it whole. */
export type Reward =
  | { kind: 'points'; wallet: Wallet; points: number; description: string | null }
  | { kind: 'tier'; wallet: Wallet; tier: string }
  | { kind: 'coupon'; campaign: typeof couponCampaigns.$inferSelect }
  | { kind: 'voucher'; campaign: Campaign };

/** How an assignment's run names what it gives: by the member who started it, else its maker. */
export type AssignmentVia = Via & { createdBy: string; viaId: string };

/** An assignment's column its reward can't do without; the row's checks keep it set. */
const column = <T>(value: T | null, what: string): T => {
  if (value === null) {
    throw new ORPCError('BAD_REQUEST', { message: `The assignment has no ${what}` });
  }

  return value;
};

/** The reward a run gives; its voucher campaign must give vouchers `at` the run: now, or later. */
export const prepareReward = async (
  tx: Tx,
  assignment: LoyaltyAssignment,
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

  const walletId = column(assignment.walletId, 'wallet');
  const wallet = await rewardWallet(tx, walletId, assignment.ownerType);

  if (assignment.reward === 'points') {
    return {
      kind: 'points',
      wallet,
      points: column(assignment.points, 'points'),
      description: assignment.description || null,
    };
  }

  assertTierReward(wallet);

  const tier = column(assignment.tier, 'tier');

  if (!liveTier(wallet, tier)) {
    throw new ORPCError('BAD_REQUEST', { message: `Tier "${tier}" is gone from ${wallet.name}` });
  }

  return { kind: 'tier', wallet, tier };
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

export const skipped = (reason: string): Outcome => ({
  status: 'skipped',
  reason,
  ...nothingGiven,
});

/** The tier, unless the owner holds it or a higher one already. */
const giveTier = async (
  tx: Tx,
  orgId: string,
  reward: Extract<Reward, { kind: 'tier' }>,
  owner: Owner,
  via: Via,
) => {
  const { wallet, tier } = reward;

  const result = await applyOwnerTier(tx, orgId, { wallet, owner, tier, keepHigher: true, via });

  if (result.changed) return awarded({ tier });

  return skipped(
    result.to === tier
      ? `Already in ${tierName(wallet, tier) ?? tier}`
      : `Keeps the higher tier ${tierName(wallet, result.to) ?? ''}`,
  );
};

/**
 * One voucher of the campaign, in the assignment's name. An owner at the campaign's limit gets
 * none and is skipped with why, as a frozen account is.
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
 * Gives the owner the reward. A frozen or closed account takes nothing: it is skipped with why,
 * and a later run tries again.
 */
export const giveReward = async (
  tx: Tx,
  orgId: string,
  reward: Reward,
  owner: Owner,
  via: AssignmentVia,
): Promise<Outcome> => {
  const account = await ownerAccount(tx, owner);

  if (account && account.status !== 'active') {
    return skipped(`Loyalty account ${account.number} is ${account.status}`);
  }

  if (reward.kind === 'tier') return giveTier(tx, orgId, reward, owner, via);

  if (reward.kind === 'coupon') {
    const [coupon] = await issueCodes(tx, orgId, reward.campaign, 1, owner);

    if (!coupon) throw new Error('No coupon code was made');

    return awarded({ couponId: coupon.id });
  }

  if (reward.kind === 'voucher') return giveVoucher(tx, orgId, reward, owner, via);

  const { entry } = await applyScoreChange(tx, orgId, {
    walletId: reward.wallet.id,
    owner,
    action: 'add',
    points: reward.points,
    description: reward.description,
    via,
  });

  return awarded({ entryId: entry.id });
};
