import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyAssignmentAwards, loyaltyAssignments } from '#/db/schema/assignments.ts';
import { couponCampaigns } from '#/db/schema/coupons.ts';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import { voucherCampaigns } from '#/db/schema/vouchers.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import type { Wallet } from '../schemas.ts';
import { notIssuing } from '../vouchers/terms.ts';
import { walletFor } from '../wallets.service.ts';
import type { Audience, AssignmentFields } from './schemas.ts';

// What an assignment may hold and how its status moves: draft → active → done, paused back to
// draft, archived from any of them for good.

export const assignmentColumns = columnsOf(loyaltyAssignments);

const badRequest = (message: string) => new ORPCError('BAD_REQUEST', { message });

export const conflict = (message: string) => new ORPCError('CONFLICT', { message });

/** The value, or BAD_REQUEST saying what to fill in. */
const need = <T>(value: T | null, message: string): T => {
  if (value === null) throw badRequest(message);

  return value;
};

export const assignmentFor = async (tx: Tx, id: string, lock = false) => {
  const query = tx
    .select(assignmentColumns)
    .from(loyaltyAssignments)
    .where(eq(loyaltyAssignments.id, id));

  const [assignment] = await (lock ? query.for('update') : query);

  if (!assignment) throw notFound('loyalty assignment');

  return assignment;
};

export type LoyaltyAssignment = Awaited<ReturnType<typeof assignmentFor>>;

/** Who it reaches, as the row keeps it; refuses an audience that reaches nobody. */
export const audienceValues = (fields: Audience) => {
  if (fields.audience === 'owners') {
    const ownerIds = [...new Set(fields.ownerIds)];

    if (!ownerIds.length) throw badRequest('Pick who gets it');

    return { ownerType: fields.ownerType, audience: fields.audience, segmentId: null, ownerIds };
  }

  if (fields.ownerType === 'user') {
    throw badRequest('Team members have no segments: pick them instead');
  }

  return {
    ownerType: fields.ownerType,
    audience: fields.audience,
    segmentId: need(fields.segmentId, 'Pick a segment'),
    ownerIds: [],
  };
};

export const liveTier = (wallet: Pick<Wallet, 'tiers'>, key: string) =>
  wallet.tiers.find((tier) => tier.key === key && !tier.deprecated);

/** Refuses a tier reward in a wallet whose tiers follow purchases: the next sale would undo it. */
export const assertTierReward = (wallet: Pick<Wallet, 'name' | 'tierMeasure'>) => {
  if (wallet.tierMeasure) {
    throw badRequest(`${wallet.name}’s tiers follow purchases, so an assignment can’t give them`);
  }
};

/** The wallet a points or tier reward goes into: not archived, and holding the owners' type. */
export const rewardWallet = async (tx: Tx, walletId: string, ownerType: OwnerType) => {
  const wallet = await walletFor(tx, walletId);

  if (wallet.archivedAt) throw badRequest(`Loyalty wallet "${wallet.name}" is archived`);

  if (wallet.ownerType !== ownerType) {
    throw badRequest(
      `Wallet "${wallet.name}" holds ${wallet.ownerType} balances, not ${ownerType}`,
    );
  }

  return wallet;
};

/**
 * The campaign a coupon reward draws from: one that makes a code for each owner. `live` also
 * wants it running, as a run does.
 */
export const rewardCampaign = async (tx: Tx, campaignId: string, live = false) => {
  const [campaign] = await tx
    .select()
    .from(couponCampaigns)
    .where(eq(couponCampaigns.id, campaignId));

  if (!campaign) throw notFound('coupon campaign');

  if (campaign.codeRule.staticCode) {
    throw badRequest(
      `${campaign.title} has one code for everyone, so it can't give each their own`,
    );
  }

  if (campaign.status === 'trash' || (live && campaign.status !== 'active')) {
    throw badRequest(`Coupon campaign ${campaign.title} is not active`);
  }

  if (live && (campaign.finishDateOfUse ?? campaign.endDate) < new Date()) {
    throw badRequest(`Coupon campaign ${campaign.title} has ended`);
  }

  return campaign;
};

/**
 * The campaign a voucher reward gives from: any but a trashed one. Given `at`, a run's time, it
 * must give vouchers then: active, and `at` within its dates.
 */
export const rewardVoucherCampaign = async (tx: Tx, campaignId: string, at: Date | null = null) => {
  const [campaign] = await tx
    .select()
    .from(voucherCampaigns)
    .where(eq(voucherCampaigns.id, campaignId));

  if (!campaign) throw notFound('voucher campaign');

  if (campaign.status === 'trash') {
    throw badRequest(`Voucher campaign ${campaign.title} is in the trash`);
  }

  const why = at ? notIssuing(campaign, at) : null;

  if (why) throw badRequest(why);

  return campaign;
};

/** What each owner gets, as the row keeps it, checked against its wallet or campaign. */
const rewardValues = async (tx: Tx, fields: AssignmentFields) => {
  const none = {
    walletId: null,
    points: null,
    couponCampaignId: null,
    voucherCampaignId: null,
    tier: null,
  };

  if (fields.reward === 'coupon') {
    const campaign = await rewardCampaign(
      tx,
      need(fields.couponCampaignId, 'Pick a coupon campaign'),
    );

    return { ...none, reward: fields.reward, couponCampaignId: campaign.id };
  }

  if (fields.reward === 'voucher') {
    const campaign = await rewardVoucherCampaign(
      tx,
      need(fields.voucherCampaignId, 'Pick a voucher campaign'),
    );

    return { ...none, reward: fields.reward, voucherCampaignId: campaign.id };
  }

  const wallet = await rewardWallet(tx, need(fields.walletId, 'Pick a wallet'), fields.ownerType);

  if (fields.reward === 'points') {
    const points = need(fields.points, 'Points must be more than zero');

    return { ...none, reward: fields.reward, walletId: wallet.id, points };
  }

  assertTierReward(wallet);

  const tier = need(fields.tier, 'Pick a tier');

  if (!liveTier(wallet, tier)) throw badRequest(`"${tier}" is not a tier of ${wallet.name}`);

  return { ...none, reward: fields.reward, walletId: wallet.id, tier };
};

/** When it runs: once, now or at `runAt`; or daily for a segment, until `endsAt`. */
const scheduleValues = (fields: AssignmentFields) => {
  if (fields.schedule === 'once')
    return { schedule: fields.schedule, runAt: fields.runAt, endsAt: null };

  if (fields.audience !== 'segment') {
    throw badRequest('Only a segment can run daily: picked owners never change');
  }

  if (fields.runAt && fields.endsAt && fields.endsAt <= fields.runAt) {
    throw badRequest('The end comes after the first run');
  }

  return { schedule: fields.schedule, runAt: fields.runAt, endsAt: fields.endsAt };
};

/** The columns a save writes. */
export const assignmentValues = async (tx: Tx, fields: AssignmentFields) => ({
  title: fields.title,
  description: fields.description,
  ...audienceValues(fields),
  ...(await rewardValues(tx, fields)),
  ...scheduleValues(fields),
});

type Values = Awaited<ReturnType<typeof assignmentValues>>;

const REWARD_COLUMNS = [
  'ownerType',
  'reward',
  'walletId',
  'points',
  'couponCampaignId',
  'voucherCampaignId',
  'tier',
] as const;

/**
 * Refuses a change an assignment can't take: any once archived, and a new reward or owner type
 * once it has awarded, skipped or failed anyone, so every owner gets the same.
 */
export const assertEditable = async (tx: Tx, previous: LoyaltyAssignment, next: Values) => {
  if (previous.status === 'archived') throw conflict('An archived assignment can’t change');

  if (REWARD_COLUMNS.every((column) => previous[column] === next[column])) return;

  const [award] = await tx
    .select({ id: loyaltyAssignmentAwards.id })
    .from(loyaltyAssignmentAwards)
    .where(eq(loyaltyAssignmentAwards.assignmentId, previous.id))
    .limit(1);

  if (award) {
    throw conflict(
      'It has reached owners already, so its reward and owner type stay: make a new assignment instead',
    );
  }
};
