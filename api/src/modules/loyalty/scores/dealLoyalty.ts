import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltyEntries, loyaltyTierLogs, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { readsCore } from '#/orpc.ts';
import { columnsOf, Id } from '#/modules/shared.ts';
import { entryColumns } from '../ledger.ts';
import { Entry, TierLog } from '../schemas.ts';
import { tierForPurchase } from '../tiers.ts';
import { prepareEarn, previewEarn } from './earn.ts';
import { dealForPoints, dealOwner, dealPurchase } from './purchases.ts';
import { type DealRule, dealRules, pointsAt, type StagePlace, tierAt } from './rules.service.ts';
import { Skip } from './schemas.ts';

// A deal as loyalty sees it, for its record: the points it earned, gave back and paid with, the
// tiers it set, and what it earns at its pipeline's earning stages, worked out as earning would.

const DealEntry = Entry.extend({ walletName: z.string(), campaignTitle: z.string().nullable() });

const DealTierLog = TierLog.extend({
  walletName: z.string(),
  fromTierName: z.string().nullable(),
  toTierName: z.string().nullable(),
});

/** What the deal earns under a campaign at the stages that earn it, as things stand now. */
const PointsAhead = z.object({
  campaignId: z.string(),
  campaignTitle: z.string(),
  walletId: z.string(),
  walletName: z.string(),
  stageIds: z.array(z.string()),
  /** Null without a customer, or when the campaign can't earn for them (`error` says why). */
  points: z.number().nullable(),
  skips: z.array(Skip),
  error: z.string().nullable(),
});

/** The tier the deal's amount sets at the stages a tier rule reaches; null: no band holds it. */
const TierAhead = z.object({
  walletId: z.string(),
  walletName: z.string(),
  stageIds: z.array(z.string()),
  tier: z.string().nullable(),
  tierName: z.string().nullable(),
  onlyUpgrade: z.boolean(),
});

const DealLoyalty = z.object({
  /** The customer who earns and pays with points; none yet: nothing is earned. */
  customerId: z.string().nullable(),
  entries: z.array(DealEntry),
  tierLogs: z.array(DealTierLog),
  earns: z.array(PointsAhead),
  /** Entering one gives back everything the deal earned and was paid with. */
  refundStageIds: z.array(z.string()),
  tiers: z.array(TierAhead),
});

const tierName = (tiers: { key: string; name: string }[], key: string | null) =>
  key === null ? null : (tiers.find((tier) => tier.key === key)?.name ?? key);

/** The pipeline's live stages, as rules read where a deal stands. */
const placesOf = async (tx: Tx, pipeline: { id: string; boardId: string }) => {
  const rows = await tx
    .select({ stageId: stages.id, probability: stages.probability })
    .from(stages)
    .where(and(eq(stages.pipelineId, pipeline.id), isNull(stages.archivedAt)))
    .orderBy(asc(stages.order));

  return rows.map((row): StagePlace => ({
    ...row,
    pipelineId: pipeline.id,
    boardId: pipeline.boardId,
  }));
};

/** Per campaign, the stages that earn it; and the stages that give everything back. */
const earningStages = (rules: DealRule[], places: StagePlace[]) => {
  const byCampaign = new Map<string, string[]>();
  const refundStageIds: string[] = [];

  for (const place of places) {
    const at = pointsAt(rules, place);

    for (const campaignId of at.earns) {
      byCampaign.set(campaignId, [...(byCampaign.get(campaignId) ?? []), place.stageId]);
    }

    if (at.refunds) refundStageIds.push(place.stageId);
  }

  return { byCampaign, refundStageIds };
};

/** Per tier rule, the stages it sets the tier at. */
const tierStages = (rules: DealRule[], places: StagePlace[]) => {
  const byRule = new Map<string, { rule: DealRule; stageIds: string[] }>();

  for (const place of places) {
    const rule = tierAt(rules, place);

    if (rule) {
      byRule.set(rule.id, {
        rule,
        stageIds: [...(byRule.get(rule.id)?.stageIds ?? []), place.stageId],
      });
    }
  }

  return [...byRule.values()];
};

const walletsOf = (tx: Tx, ids: string[]) =>
  ids.length
    ? tx
        .select({ id: loyaltyWallets.id, name: loyaltyWallets.name, tiers: loyaltyWallets.tiers })
        .from(loyaltyWallets)
        .where(inArray(loyaltyWallets.id, ids))
    : Promise.resolve([]);

/** What the deal moved, oldest first, with the wallets' and campaigns' names. */
const history = async (tx: Tx, dealId: string) => {
  const entries = await tx
    .select({
      ...entryColumns,
      walletName: loyaltyWallets.name,
      campaignTitle: loyaltyScoreCampaigns.title,
    })
    .from(loyaltyEntries)
    .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, loyaltyEntries.walletId))
    .leftJoin(loyaltyScoreCampaigns, eq(loyaltyScoreCampaigns.id, loyaltyEntries.campaignId))
    .where(and(eq(loyaltyEntries.targetType, 'deal'), eq(loyaltyEntries.targetId, dealId)))
    .orderBy(asc(loyaltyEntries.createdAt))
    .limit(500);

  const logs = await tx
    .select({
      ...columnsOf(loyaltyTierLogs),
      walletName: loyaltyWallets.name,
      walletTiers: loyaltyWallets.tiers,
    })
    .from(loyaltyTierLogs)
    .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, loyaltyTierLogs.walletId))
    .where(and(eq(loyaltyTierLogs.targetType, 'deal'), eq(loyaltyTierLogs.targetId, dealId)))
    .orderBy(asc(loyaltyTierLogs.createdAt))
    .limit(200);

  const tierLogs = logs.map(({ walletTiers, ...log }) => ({
    ...log,
    fromTierName: tierName(walletTiers, log.fromTier),
    toTierName: tierName(walletTiers, log.toTier),
  }));

  return { entries, tierLogs };
};

/** The tiers the deal's amount sets where tier rules reach its pipeline. */
const tiersAhead = async (tx: Tx, rules: DealRule[], places: StagePlace[], amount: number) => {
  const reached = tierStages(rules, places);
  const wallets = await walletsOf(tx, [...new Set(reached.map(({ rule }) => rule.walletId ?? ''))]);

  return reached.flatMap(({ rule, stageIds }) => {
    const wallet = wallets.find((candidate) => candidate.id === rule.walletId);

    if (!wallet) return [];

    const outcome = tierForPurchase(wallet.tiers, { bands: rule.bands }, amount);
    const tier = 'tier' in outcome ? outcome.tier : null;

    return [
      {
        walletId: wallet.id,
        walletName: wallet.name,
        stageIds,
        tier,
        tierName: tierName(wallet.tiers, tier),
        onlyUpgrade: rule.onlyUpgrade,
      },
    ];
  });
};

/** Everything but the points ahead, which ask core: read in one transaction. */
const readDeal = async (tx: Tx, member: PluginMember, dealId: string) => {
  const { pipeline } = await dealFor(tx, member, dealId);
  const deal = await dealForPoints(tx, dealId);
  const purchase = await dealPurchase(tx, deal);
  const rules = await dealRules(tx);
  const places = await placesOf(tx, pipeline);
  const { byCampaign, refundStageIds } = earningStages(rules, places);

  const campaigns = byCampaign.size
    ? await tx
        .select({
          id: loyaltyScoreCampaigns.id,
          title: loyaltyScoreCampaigns.title,
          walletId: loyaltyScoreCampaigns.walletId,
          walletName: loyaltyWallets.name,
        })
        .from(loyaltyScoreCampaigns)
        .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, loyaltyScoreCampaigns.walletId))
        .where(inArray(loyaltyScoreCampaigns.id, [...byCampaign.keys()]))
        .orderBy(asc(loyaltyScoreCampaigns.order))
    : [];

  return {
    deal,
    purchase,
    campaigns: campaigns.map((campaign) => ({
      ...campaign,
      stageIds: byCampaign.get(campaign.id) ?? [],
    })),
    refundStageIds,
    tiers: await tiersAhead(tx, rules, places, deal.totalAmount),
    ...(await history(tx, dealId)),
  };
};

type Read = Awaited<ReturnType<typeof readDeal>>;

/**
 * What the deal earns under each campaign, by the very evaluation earning runs; a campaign that
 * can't earn for the customer says why instead of failing the rest.
 */
const pointsAhead = (
  orgId: string,
  inOrg: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  read: Read,
) => {
  const owner = dealOwner(read.deal);
  const target = { targetType: 'deal' as const, targetId: read.deal.id };

  return Promise.all(
    read.campaigns.map(async ({ id, title, ...campaign }) => {
      const base = { ...campaign, campaignId: id, campaignTitle: title };

      if (!owner) return { ...base, points: null, skips: [], error: null };

      const request = { campaignId: id, owner, purchase: read.purchase, target };

      try {
        const prepared = await prepareEarn(orgId, request);
        const preview = await inOrg((tx) => previewEarn(tx, request, prepared));

        return { ...base, ...preview, error: null };
      } catch (error) {
        if (!(error instanceof ORPCError) || error.status >= 500) throw error;

        return { ...base, points: null, skips: [], error: error.message };
      }
    }),
  );
};

/** The deal's loyalty: what it moved, and what its stages would earn, give back or set. */
const ofDeal = readsCore(permission('loyalty.view'), permission('deal.manage'))
  .route({
    summary: "Get a deal's loyalty: points and tiers it moved, and what its stages earn or refund",
  })
  .input(z.object({ dealId: Id }))
  .output(DealLoyalty)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const read = await inOrg((tx) => readDeal(tx, member, input.dealId));

    return {
      customerId: read.deal.customerId,
      entries: read.entries,
      tierLogs: read.tierLogs,
      earns: await pointsAhead(member.orgId, inOrg, read),
      refundStageIds: read.refundStageIds,
      tiers: read.tiers,
    };
  });

export const dealLoyaltyProcedures = { ofDeal };
