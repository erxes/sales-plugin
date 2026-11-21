import { ORPCError } from '@orpc/server';
import type { Tx } from '#/db/client.ts';
import type { couponCampaigns } from '#/db/schema/coupons.ts';
import { ownerAccount } from '../accounts.service.ts';
import { issueCodes } from '../coupons/issue.ts';
import type { Via } from '../events.ts';
import { applyScoreChange } from '../ledger.ts';
import type { Owner, Wallet } from '../schemas.ts';
import { applyOwnerTier } from '../tiers.ts';
import { tierName } from '../wallets.service.ts';
import {
  assertTierReward,
  type LoyaltyAssignment,
  liveTier,
  rewardCampaign,
  rewardWallet,
} from './assignments.service.ts';

// What an assignment gives one owner, inside the run's transaction: points into a wallet, a code
// of a coupon campaign that only their sales use, or a wallet's tier, keeping a higher one.

/** What each owner gets, checked once a batch: a wallet or campaign that can't give fails it whole. */
export type Reward =
  | { kind: 'points'; wallet: Wallet; points: number; description: string | null }
  | { kind: 'tier'; wallet: Wallet; tier: string }
  | { kind: 'coupon'; campaign: typeof couponCampaigns.$inferSelect };

/** An assignment's column its reward can't do without; the row's checks keep it set. */
const column = <T>(value: T | null, what: string): T => {
  if (value === null) {
    throw new ORPCError('BAD_REQUEST', { message: `The assignment has no ${what}` });
  }

  return value;
};

export const prepareReward = async (tx: Tx, assignment: LoyaltyAssignment): Promise<Reward> => {
  if (assignment.reward === 'coupon') {
    const campaignId = column(assignment.couponCampaignId, 'coupon campaign');

    return { kind: 'coupon', campaign: await rewardCampaign(tx, campaignId, true) };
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
  tier: string | null;
};

const awarded = (given: Partial<Pick<Outcome, 'entryId' | 'couponId' | 'tier'>>): Outcome => ({
  status: 'awarded',
  reason: null,
  entryId: given.entryId ?? null,
  couponId: given.couponId ?? null,
  tier: given.tier ?? null,
});

export const skipped = (reason: string): Outcome => ({
  status: 'skipped',
  reason,
  entryId: null,
  couponId: null,
  tier: null,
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
 * Gives the owner the reward. A frozen or closed account takes nothing: it is skipped with why,
 * and a later run tries again.
 */
export const giveReward = async (
  tx: Tx,
  orgId: string,
  reward: Reward,
  owner: Owner,
  via: Via,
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
